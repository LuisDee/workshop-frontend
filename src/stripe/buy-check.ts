import { z } from 'astro/zod';

export interface Expected {
  readonly outcome: 'paid' | 'unpaid';
  readonly amount: number;
  readonly currency: string;
  readonly paymentLinkId: string;
  readonly accountId: string;
}

export interface ObservedSession {
  readonly status: string;
  readonly paymentStatus: string;
  readonly amountTotal: number;
  readonly currency: string;
  readonly paymentLinkId: string;
  readonly accountId: string;
}

const rawSession = z.object({
  status: z.string(),
  payment_status: z.string(),
  amount_total: z.number().int(),
  currency: z.string(),
  payment_link: z.string(),
});

export function parseSession(raw: unknown, accountId: string): ObservedSession {
  const parsed = rawSession.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      `session is not readable: ${z.prettifyError(parsed.error)}`,
    );
  }
  const session = parsed.data;
  return {
    status: session.status,
    paymentStatus: session.payment_status,
    amountTotal: session.amount_total,
    currency: session.currency,
    paymentLinkId: session.payment_link,
    accountId,
  };
}

export function checkSession(
  expected: Expected,
  observed: ObservedSession,
): readonly string[] {
  const lines: string[] = [];
  const differs = (label: string, want: unknown, got: unknown) => {
    if (want !== got) {
      lines.push(`${label}: expected ${String(want)}, got ${String(got)}`);
    }
  };
  differs('amount', expected.amount, observed.amountTotal);
  differs('currency', expected.currency, observed.currency);
  differs('payment link', expected.paymentLinkId, observed.paymentLinkId);
  differs('account', expected.accountId, observed.accountId);

  const isPaid =
    observed.status === 'complete' && observed.paymentStatus === 'paid';
  if (expected.outcome === 'paid' && !isPaid) {
    lines.push(
      `paid: expected a complete, paid session, got status ${observed.status}, payment ${observed.paymentStatus}`,
    );
  }
  if (
    expected.outcome === 'unpaid' &&
    (observed.paymentStatus === 'paid' || observed.status === 'complete')
  ) {
    lines.push(
      `unpaid: expected an open, unpaid session, got status ${observed.status}, payment ${observed.paymentStatus}`,
    );
  }
  return lines;
}
