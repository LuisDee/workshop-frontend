import { fc, test } from '@fast-check/vitest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { inScope, ledgerView, type Unmatched } from '../../src/record/derive';
import {
  isMoneyRow,
  type LedgerEntry,
  type PaymentRow,
  type Row,
} from '../../src/record/row';
import {
  SCOPE,
  blockNetwork,
  chargeRefundedEvent,
  d1Ledger,
  disputeEvent,
  harness,
  openDatabase,
  refundEvent,
  rowOf,
  sessionEvent,
  type TestDatabase,
} from './support/record';

const attendees = (rows: readonly LedgerEntry[], scope = SCOPE) =>
  ledgerView(rows, scope).attendees;

describe('who counts as a place, against the real database', () => {
  let database: TestDatabase;
  beforeAll(async () => {
    blockNetwork();
    database = await openDatabase();
  }, 60_000);
  afterAll(async () => {
    await database.dispose();
  });
  beforeEach(async () => {
    await database.reset();
  });

  it('stores a lesson, a dashboard invoice and a saved card, and counts none of them', async () => {
    const h = harness(d1Ledger(database));
    const sent = [
      sessionEvent({
        sessionId: 'cs_lesson',
        paymentLink: 'plink_private_lesson',
        workshop: null,
      }),
      sessionEvent({
        sessionId: 'cs_dashboard',
        paymentLink: null,
        workshop: null,
      }),
      sessionEvent({
        sessionId: 'cs_setup',
        mode: 'setup',
        paymentStatus: 'no_payment_required',
        paymentIntent: null,
        amount: 0,
        paymentLink: null,
        workshop: null,
      }),
    ];
    for (const event of sent) expect((await h.deliver(event)).status).toBe(200);
    const stored = await d1Ledger(database).all();
    expect(
      stored
        .filter(isMoneyRow)
        .map((row) => row.objectId)
        .sort(),
    ).toEqual(['cs_dashboard', 'cs_lesson', 'cs_setup']);
    expect(attendees(stored, SCOPE)).toEqual([]);
  });

  it('counts a place from the workshop link, and one that only carries the label', async () => {
    const h = harness(d1Ledger(database));
    await h.deliver(sessionEvent({ sessionId: 'cs_link', workshop: null }));
    await h.deliver(
      sessionEvent({
        sessionId: 'cs_label',
        paymentLink: null,
        workshop: SCOPE.workshop,
      }),
    );
    const who = attendees(await d1Ledger(database).all(), SCOPE);
    expect(who.map((a) => `${a.sessionId} ${a.state}`)).toEqual([
      'cs_label paid',
      'cs_link paid',
    ]);
  });

  it('reads the mode and the label back from the table exactly as Stripe gave them', async () => {
    const h = harness(d1Ledger(database));
    await h.deliver(sessionEvent({ sessionId: 'cs_a', workshop: 'wk-x' }));
    const [row] = await d1Ledger(database).all();
    expect(row).toMatchObject({ mode: 'payment', workshop: 'wk-x' });
  });
});

describe('the scope test, row by row', () => {
  const place = (options: Parameters<typeof sessionEvent>[0] = {}): Row =>
    rowOf(sessionEvent(options));
  const counts = (options: Parameters<typeof sessionEvent>[0]) =>
    attendees([place(options)], SCOPE).length === 1;

  it.each([
    ['its own link', { workshop: null }, true],
    ['its label and no link', { paymentLink: null }, true],
    [
      'another link and no label',
      { paymentLink: 'plink_x', workshop: null },
      false,
    ],
    [
      'another link and another label',
      { paymentLink: 'plink_x', workshop: 'wk-x' },
      false,
    ],
    ['no link and no label', { paymentLink: null, workshop: null }, false],
    [
      'a label that differs only in case',
      { paymentLink: null, workshop: 'WK-TEST' },
      false,
    ],
    [
      'a label that starts with its label',
      { paymentLink: null, workshop: 'wk-test-2' },
      false,
    ],
    [
      'a label that its label starts with',
      { paymentLink: null, workshop: 'wk' },
      false,
    ],
    ['its own link in setup mode', { mode: 'setup' }, false],
    ['its label in subscription mode', { mode: 'subscription' }, false],
  ])('%s', (_name, options, expected) => {
    expect(counts(options)).toBe(expected);
  });

  it('does not count a failed payment from another product either', () => {
    const failed = rowOf(
      sessionEvent({
        type: 'checkout.session.async_payment_failed',
        paymentLink: 'plink_x',
        workshop: null,
      }),
    );
    expect(attendees([failed], SCOPE)).toEqual([]);
  });

  it('does not turn the refund of another product into a refund with no payment', () => {
    const rows = [
      place({ sessionId: 'cs_lesson', paymentLink: 'plink_x', workshop: null }),
      rowOf(refundEvent({ paymentIntent: 'pi_cs_lesson', amount: 6500 })),
    ];
    expect(attendees(rows, SCOPE)).toEqual([]);
  });

  it('exposes the same test it applies', () => {
    expect(inScope(place() as PaymentRow, SCOPE)).toBe(true);
  });
});

interface Spec {
  readonly link: 'plink_early' | 'plink_other' | null;
  readonly mode: 'payment' | 'setup' | 'subscription';
  readonly label: 'wk-test' | 'wk-other' | null;
  readonly refunded: boolean;
}

const spec = fc.record({
  link: fc.constantFrom('plink_early', 'plink_other', null),
  mode: fc.constantFrom('payment', 'setup', 'subscription'),
  label: fc.constantFrom('wk-test', 'wk-other', null),
  refunded: fc.boolean(),
}) as fc.Arbitrary<Spec>;

const counted = (s: Spec) =>
  s.mode === 'payment' && (s.link === 'plink_early' || s.label === 'wk-test');

function rowsOf(specs: readonly Spec[], from = 0): Row[] {
  return specs.flatMap((s, i) => {
    const id = `cs_${String(from + i)}`;
    const pay = rowOf(
      sessionEvent({
        sessionId: id,
        eventId: `evt_${id}`,
        paymentLink: s.link,
        mode: s.mode,
        workshop: s.label,
        created: 1000 + i,
      }),
    );
    return s.refunded
      ? [
          pay,
          rowOf(
            refundEvent({
              eventId: `evt_re_${id}`,
              refundId: `re_${id}`,
              paymentIntent: `pi_${id}`,
              created: 2000 + i,
            }),
          ),
        ]
      : [pay];
  });
}

const expectedSessions = (specs: readonly Spec[]) =>
  specs.flatMap((s, i) => (counted(s) ? [`cs_${String(i)}`] : [])).sort();

const foreign = (specs: readonly Spec[]) => specs.filter((s) => !counted(s));

function reorder(rows: readonly Row[], picks: readonly number[]): Row[] {
  const key = (row: Row) => picks[rows.indexOf(row) % picks.length] ?? 0;
  return [...rows].sort(
    (a, b) => key(a) - key(b) || rows.indexOf(b) - rows.indexOf(a),
  );
}

describe('the scope holds for any mix of products', () => {
  test.prop([fc.array(spec, { maxLength: 8 })], { numRuns: 300 })(
    'a place is exactly a payment-mode checkout from the workshop link or label',
    (specs) => {
      const placed = attendees(rowsOf(specs), SCOPE)
        .map((a) => a.sessionId)
        .sort();
      expect(placed).toEqual(expectedSessions(specs));
    },
  );

  test.prop(
    [
      fc.array(spec, { maxLength: 8 }),
      fc.array(fc.nat(), { minLength: 1, maxLength: 30 }),
    ],
    { numRuns: 300 },
  )('the order the rows arrive in changes nothing', (specs, picks) => {
    const rows = rowsOf(specs);
    const shuffled = reorder(rows, picks);
    expect(attendees(shuffled, SCOPE)).toEqual(attendees(rows, SCOPE));
  });

  test.prop(
    [fc.array(spec, { maxLength: 6 }), fc.array(spec, { maxLength: 6 })],
    {
      numRuns: 300,
    },
  )(
    'rows of other products, refunds included, never change the answer',
    (mine, rest) => {
      const together = [...rowsOf(mine), ...rowsOf(foreign(rest), 100)];
      expect(attendees(together, SCOPE)).toEqual(
        attendees(rowsOf(mine), SCOPE),
      );
    },
  );
});

type Bare =
  'refund_by_intent' | 'refund_by_charge' | 'dispute' | 'charge_total';

const bare = fc.constantFrom<Bare>(
  'refund_by_intent',
  'refund_by_charge',
  'dispute',
  'charge_total',
);

/** Money on the same account that no checkout of ours ever carried. */
function bareRows(kinds: readonly Bare[]): {
  rows: Row[];
  expected: Unmatched[];
} {
  const rows: Row[] = [];
  const expected: Unmatched[] = [];
  kinds.forEach((kind, i) => {
    const id = `dash_${String(i)}`;
    if (kind === 'refund_by_intent' || kind === 'refund_by_charge') {
      const byIntent = kind === 'refund_by_intent';
      rows.push(
        rowOf(
          refundEvent({
            refundId: `re_${id}`,
            paymentIntent: byIntent ? `pi_${id}` : null,
            charge: byIntent ? null : `ch_${id}`,
          }),
        ),
      );
      expected.push({
        kind: 'refund',
        objectId: `re_${id}`,
        paymentIntent: byIntent ? `pi_${id}` : null,
        chargeId: byIntent ? null : `ch_${id}`,
        amount: 6500,
        status: 'succeeded',
      });
    } else if (kind === 'dispute') {
      rows.push(
        rowOf(
          disputeEvent({ disputeId: `dp_${id}`, paymentIntent: `pi_${id}` }),
        ),
      );
      expected.push({
        kind: 'dispute',
        objectId: `dp_${id}`,
        paymentIntent: `pi_${id}`,
        chargeId: null,
        amount: 6500,
        status: 'needs_response',
      });
    } else {
      rows.push(rowOf(chargeRefundedEvent({ chargeId: `ch_${id}` })));
      expected.push({
        kind: 'charge_refunded',
        objectId: `ch_${id}`,
        paymentIntent: null,
        chargeId: `ch_${id}`,
        amount: 6500,
        status: 'refunded',
      });
    }
  });
  return { rows, expected };
}

const strayRefunds = (specs: readonly Spec[], from = 0): Unmatched[] =>
  specs.flatMap((s, i) => (s.refunded && !counted(s) ? [stray(from + i)] : []));

const stray = (n: number): Unmatched => ({
  kind: 'refund',
  objectId: `re_cs_${String(n)}`,
  paymentIntent: `pi_cs_${String(n)}`,
  chargeId: null,
  amount: 6500,
  status: 'succeeded',
});

const byKeys = (list: readonly Unmatched[]) =>
  [...list].sort((a, b) =>
    `${a.kind}|${a.objectId}` < `${b.kind}|${b.objectId}` ? -1 : 1,
  );

describe('money that belongs to no place of ours', () => {
  test.prop(
    [
      fc.array(spec, { maxLength: 5 }),
      fc.array(spec, { maxLength: 5 }),
      fc.array(bare, { maxLength: 6 }),
      fc.array(fc.nat(), { minLength: 1, maxLength: 30 }),
    ],
    { numRuns: 300 },
  )(
    'bare payment intents, refunds and disputes never change who is coming, and all of them are unmatched',
    (mine, rest, kinds, picks) => {
      const other = foreign(rest);
      const extra = bareRows(kinds);
      const together = reorder(
        [...rowsOf(mine), ...rowsOf(other, 100), ...extra.rows],
        picks,
      );
      const view = ledgerView(together, SCOPE);
      expect(view.attendees).toEqual(attendees(rowsOf(mine)));
      expect(byKeys(view.unmatched)).toEqual(
        byKeys([
          ...strayRefunds(mine),
          ...strayRefunds(other, 100),
          ...extra.expected,
        ]),
      );
    },
  );

  test.prop([fc.array(bare, { maxLength: 6 })], { numRuns: 100 })(
    'bare money alone leaves the list empty',
    (kinds) => {
      const view = ledgerView(bareRows(kinds).rows, SCOPE);
      expect(view.attendees).toEqual([]);
      expect(view.unmatched).toHaveLength(kinds.length);
    },
  );
});

describe('a refund of another product is listed once, at its latest status', () => {
  it('lists a lesson refund that went pending and then succeeded as one entry, whatever the arrival order', () => {
    const pending = rowOf(
      refundEvent({
        refundId: 're_lesson',
        paymentIntent: 'pi_lesson',
        amount: 4000,
        status: 'pending',
        type: 'refund.created',
        created: 100,
      }),
    );
    const done = rowOf(
      refundEvent({
        refundId: 're_lesson',
        paymentIntent: 'pi_lesson',
        amount: 4000,
        status: 'succeeded',
        type: 'refund.updated',
        created: 101,
      }),
    );
    const place = rowOf(
      sessionEvent({ sessionId: 'cs_g1', paymentIntent: 'pi_g1' }),
    );
    for (const rows of [
      [place, pending, done],
      [done, pending, place],
    ]) {
      expect(ledgerView(rows, SCOPE).unmatched).toMatchObject([
        { kind: 'refund', objectId: 're_lesson', status: 'succeeded' },
      ]);
    }
  });
});
