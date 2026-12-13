import { z } from 'astro/zod';

const expectSchema = z.object({
  payment: z.enum(['paid', 'unpaid']),
  countDelta: z.union([z.literal(0), z.literal(1)]),
  reachesThanks: z.boolean(),
});

const observedSchema = z.object({
  finalUrl: z.string(),
  sessionStatus: z.string().nullable(),
  paymentStatus: z.string().nullable(),
  countBefore: z.number().int().nullable(),
  countAfter: z.number().int().nullable(),
  saw: z.string(),
  error: z.string().nullable(),
});

const rowSchema = z.object({
  id: z.string(),
  group: z.string(),
  expect: expectSchema,
  observed: observedSchema,
  verdict: z.enum(['PASS', 'FAIL', 'CANNOT']),
  reasons: z.array(z.string()),
  moneyFault: z.boolean(),
  note: z.string(),
});

export type Expect = z.infer<typeof expectSchema>;
export type Observed = z.infer<typeof observedSchema>;
export type Row = z.infer<typeof rowSchema>;
export type Verdict = Row['verdict'];

export interface Case {
  readonly id: string;
  readonly group: string;
  readonly expect: Expect;
  readonly note: string;
  readonly cannot?: string;
}

export interface Judgement {
  readonly verdict: Verdict;
  readonly reasons: readonly string[];
  readonly moneyFault: boolean;
}

const THANKS = '/thanks/?session_id=';

export function judge(c: Case, seen: Observed): Judgement {
  if (c.cannot !== undefined) {
    return { verdict: 'CANNOT', reasons: [c.cannot], moneyFault: false };
  }
  const money: string[] = [];
  const other: string[] = [];
  const delta =
    seen.countBefore === null || seen.countAfter === null
      ? null
      : seen.countAfter - seen.countBefore;
  const isPaid = seen.paymentStatus === 'paid';

  if (delta !== null && delta > c.expect.countDelta) {
    money.push(
      c.expect.payment === 'unpaid'
        ? `count rose by ${String(delta)} on a case that must not be paid`
        : `count rose by ${String(delta)}, expected ${String(c.expect.countDelta)}`,
    );
  }
  if (isPaid && c.expect.payment === 'unpaid') {
    money.push('Stripe reports a paid session on a case that must not be paid');
  }
  if (isPaid && !seen.finalUrl.includes(THANKS)) {
    money.push(
      `paid session did not end on ${THANKS}, ended on ${seen.finalUrl}`,
    );
  }
  if (seen.error !== null) {
    other.push(`browser step failed: ${seen.error}`);
  }
  if (isPaid !== (c.expect.payment === 'paid')) {
    other.push(
      `payment: expected ${c.expect.payment}, Stripe says ${seen.paymentStatus ?? 'no session'}`,
    );
  }
  if (delta !== null && delta < c.expect.countDelta) {
    other.push(
      `count rose by ${String(delta)}, expected ${String(c.expect.countDelta)}`,
    );
  }
  if (seen.finalUrl.includes(THANKS) !== c.expect.reachesThanks) {
    other.push(
      `thanks page: expected ${c.expect.reachesThanks ? 'reached' : 'not reached'}, ended on ${seen.finalUrl}`,
    );
  }
  const reasons = [...money, ...other];
  return {
    verdict: reasons.length === 0 ? 'PASS' : 'FAIL',
    reasons,
    moneyFault: money.length > 0,
  };
}

export function summary(rows: readonly Row[]) {
  const count = (v: Verdict) => rows.filter((r) => r.verdict === v).length;
  return { pass: count('PASS'), fail: count('FAIL'), cannot: count('CANNOT') };
}

export function parseRow(line: string): Row {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch (error) {
    throw new Error(
      `matrix row is not JSON: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  const parsed = rowSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      `matrix row is not valid: ${z.prettifyError(parsed.error)}`,
    );
  }
  return parsed.data;
}

const HEADER = [
  'case',
  'what the buyer saw',
  'final URL',
  'payment status (Stripe)',
  'count before to after',
  'verdict',
  'reason',
];

const cell = (text: string | null) => {
  const flat = (text ?? '').replace(/\s*\n\s*/g, ' ').trim();
  return flat === '' ? 'none' : flat.replaceAll('|', '\\|');
};

const line = (cells: readonly (string | null)[]) =>
  `| ${cells.map(cell).join(' | ')} |`;

export function renderMatrix(rows: readonly Row[]): string {
  const { pass, fail, cannot } = summary(rows);
  const body = rows.map((r) => {
    const o = r.observed;
    const counts =
      o.countBefore === null || o.countAfter === null
        ? null
        : `${String(o.countBefore)} to ${String(o.countAfter)}`;
    return line([
      r.id,
      o.saw,
      o.finalUrl,
      o.paymentStatus ?? 'no session',
      counts,
      r.verdict,
      r.reasons.join('; '),
    ]);
  });
  return [
    line(HEADER),
    line(HEADER.map(() => '---')),
    ...body,
    '',
    `${String(pass)} PASS, ${String(fail)} FAIL, ${String(cannot)} CANNOT`,
    '',
  ].join('\n');
}
