import { describe, expect, it } from 'vitest';
import {
  chargeRefundedEvent,
  disputeEvent,
  refundEvent,
  rowOf,
  sessionEvent,
  viewIn,
  attendeesIn as attendees,
} from './support/record';

/**
 * The owner's attendee list and the money Stripe reported that ties to no
 * place, read from plain rows. Every expectation is worked out by hand from
 * the requirement, not copied from a run.
 */

describe('which checkouts are places of this workshop', () => {
  it('counts a payment with no payment link only when it carries the workshop label', () => {
    const rows = [
      rowOf(
        sessionEvent({
          sessionId: 'cs_label',
          paymentLink: null,
          workshop: 'wk-test',
        }),
      ),
      rowOf(
        sessionEvent({
          sessionId: 'cs_foreign',
          paymentLink: null,
          workshop: 'wk-other',
        }),
      ),
      rowOf(
        sessionEvent({
          sessionId: 'cs_bare',
          paymentLink: null,
          workshop: null,
        }),
      ),
    ];
    expect(attendees(rows).map((a) => [a.sessionId, a.link])).toEqual([
      ['cs_label', null],
    ]);
  });

  it('counts a payment from the own link whatever its label says, and drops one from another link with no label', () => {
    const rows = [
      rowOf(
        sessionEvent({
          sessionId: 'cs_own',
          paymentLink: 'plink_early',
          workshop: 'wk-other',
        }),
      ),
      rowOf(
        sessionEvent({
          sessionId: 'cs_lesson',
          paymentLink: 'plink_lesson',
          workshop: null,
        }),
      ),
    ];
    expect(attendees(rows).map((a) => [a.sessionId, a.link])).toEqual([
      ['cs_own', 'plink_early'],
    ]);
  });

  it('never lists a payment that is out of scope as unmatched money, with or without a payment intent', () => {
    const rows = [
      rowOf(
        sessionEvent({
          sessionId: 'cs_setup',
          mode: 'setup',
          paymentIntent: null,
        }),
      ),
      rowOf(
        sessionEvent({
          sessionId: 'cs_lesson',
          paymentLink: 'plink_lesson',
          workshop: null,
          paymentIntent: 'pi_lesson',
        }),
      ),
      rowOf(
        sessionEvent({
          sessionId: 'cs_lesson_nopi',
          paymentLink: 'plink_lesson',
          workshop: null,
          paymentIntent: null,
        }),
      ),
    ];
    expect(viewIn(rows)).toEqual({ attendees: [], unmatched: [] });
  });

  it('lists a refund of an out-of-scope payment as unmatched money, and only the refund', () => {
    const rows = [
      rowOf(
        sessionEvent({
          sessionId: 'cs_lesson',
          paymentLink: 'plink_lesson',
          workshop: null,
          paymentIntent: 'pi_lesson',
        }),
      ),
      rowOf(
        refundEvent({
          refundId: 're_l',
          paymentIntent: 'pi_lesson',
          amount: 3000,
        }),
      ),
    ];
    expect(viewIn(rows)).toEqual({
      attendees: [],
      unmatched: [
        {
          kind: 'refund',
          objectId: 're_l',
          paymentIntent: 'pi_lesson',
          chargeId: null,
          amount: 3000,
          status: 'succeeded',
        },
      ],
    });
  });
});

describe('a refund that names only its charge', () => {
  const pay = rowOf(sessionEvent({ sessionId: 'cs_1' }));

  it('is joined to the payment through the charge, whichever event arrived first', () => {
    const rows = [
      rowOf(
        refundEvent({
          refundId: 're_1',
          charge: 'ch_1',
          amount: 6500,
          created: 1_000,
        }),
      ),
      rowOf(
        chargeRefundedEvent({
          chargeId: 'ch_1',
          paymentIntent: 'pi_cs_1',
          amountRefunded: 2000,
          created: 2_000,
        }),
      ),
      pay,
    ];
    expect(viewIn(rows)).toMatchObject({
      attendees: [
        { sessionId: 'cs_1', state: 'refunded', refundedAmount: 6500 },
      ],
      unmatched: [],
    });
  });

  it('is joined through the charge to a dispute row as well', () => {
    const rows = [
      pay,
      rowOf(
        chargeRefundedEvent({
          chargeId: 'ch_1',
          paymentIntent: 'pi_cs_1',
          amountRefunded: 1000,
        }),
      ),
      rowOf(disputeEvent({ disputeId: 'dp_1', charge: 'ch_1' })),
    ];
    expect(viewIn(rows)).toMatchObject({
      attendees: [{ sessionId: 'cs_1', state: 'disputed' }],
      unmatched: [],
    });
  });

  it('stays unmatched when no row ties its charge to a payment intent', () => {
    const rows = [
      pay,
      rowOf(
        refundEvent({ refundId: 're_1', charge: 'ch_unknown', amount: 6500 }),
      ),
    ];
    expect(viewIn(rows)).toMatchObject({
      attendees: [{ sessionId: 'cs_1', state: 'paid', refundedAmount: 0 }],
      unmatched: [{ kind: 'refund', objectId: 're_1', chargeId: 'ch_unknown' }],
    });
  });
});

describe('money tied to no place of this workshop', () => {
  it('reports each kind with its own ids, amount and status, sorted by kind then id', () => {
    const rows = [
      rowOf(
        refundEvent({
          refundId: 're_b',
          paymentIntent: 'pi_gone',
          amount: 1500,
          status: 'pending',
        }),
      ),
      rowOf(refundEvent({ refundId: 're_a', amount: 700 })),
      rowOf(
        disputeEvent({
          disputeId: 'dp_1',
          charge: 'ch_9',
          status: 'needs_response',
        }),
      ),
      rowOf(chargeRefundedEvent({ chargeId: 'ch_5', amountRefunded: 4000 })),
    ];
    expect(viewIn(rows).unmatched).toEqual([
      {
        kind: 'charge_refunded',
        objectId: 'ch_5',
        paymentIntent: null,
        chargeId: 'ch_5',
        amount: 4000,
        status: 'refunded',
      },
      {
        kind: 'dispute',
        objectId: 'dp_1',
        paymentIntent: null,
        chargeId: 'ch_9',
        amount: 6500,
        status: 'needs_response',
      },
      {
        kind: 'refund',
        objectId: 're_a',
        paymentIntent: null,
        chargeId: null,
        amount: 700,
        status: 'succeeded',
      },
      {
        kind: 'refund',
        objectId: 're_b',
        paymentIntent: 'pi_gone',
        chargeId: null,
        amount: 1500,
        status: 'pending',
      },
    ]);
  });

  it('keeps two unrelated orphans apart and reports an orphan object once, at its latest state', () => {
    const rows = [
      rowOf(
        refundEvent({
          refundId: 're_1',
          status: 'pending',
          amount: 6500,
          created: 1_000,
        }),
      ),
      rowOf(
        refundEvent({
          type: 'refund.updated',
          refundId: 're_1',
          status: 'succeeded',
          amount: 6500,
          created: 2_000,
        }),
      ),
      rowOf(refundEvent({ refundId: 're_2', amount: 900, created: 1_500 })),
    ];
    expect(
      viewIn(rows).unmatched.map((u) => [u.objectId, u.status, u.amount]),
    ).toEqual([
      ['re_1', 'succeeded', 6500],
      ['re_2', 'succeeded', 900],
    ]);
  });

  it('does not list money that belongs to a counted payment', () => {
    const rows = [
      rowOf(sessionEvent({ sessionId: 'cs_1' })),
      rowOf(
        refundEvent({
          refundId: 're_1',
          paymentIntent: 'pi_cs_1',
          amount: 2000,
        }),
      ),
    ];
    expect(viewIn(rows).unmatched).toEqual([]);
  });
});

describe('a payment with no payment intent', () => {
  it('is paid and takes none of the unrelated money in the record', () => {
    const rows = [
      rowOf(sessionEvent({ sessionId: 'cs_n', paymentIntent: null })),
      rowOf(refundEvent({ refundId: 're_x', amount: 6500 })),
      rowOf(disputeEvent({ disputeId: 'dp_x' })),
    ];
    expect(viewIn(rows)).toMatchObject({
      attendees: [{ sessionId: 'cs_n', state: 'paid', refundedAmount: 0 }],
      unmatched: [
        { kind: 'dispute', objectId: 'dp_x' },
        { kind: 'refund', objectId: 're_x' },
      ],
    });
  });
});

describe('a checkout whose async payment failed', () => {
  const failed = (options: Parameters<typeof sessionEvent>[0]) =>
    rowOf(
      sessionEvent({
        type: 'checkout.session.async_payment_failed',
        paymentStatus: 'unpaid',
        ...options,
      }),
    );

  it('shows the buyer as failed, from the first failure reported', () => {
    const rows = [
      failed({
        sessionId: 'cs_f',
        eventId: 'evt_f2',
        name: 'Second Try',
        email: 'second@example.test',
        instagram: '@second',
        created: 2_000,
      }),
      failed({
        sessionId: 'cs_f',
        eventId: 'evt_f1',
        name: 'First Try',
        email: 'first@example.test',
        instagram: '@first',
        created: 1_000,
      }),
    ];
    expect(attendees(rows)).toEqual([
      {
        sessionId: 'cs_f',
        name: 'First Try',
        email: 'first@example.test',
        instagram: '@first',
        paidAmount: 0,
        refundedAmount: 0,
        currency: 'usd',
        link: 'plink_early',
        state: 'failed',
      },
    ]);
  });

  it('shows no failed buyer once the same checkout was paid, even when the failure came later', () => {
    const rows = [
      rowOf(sessionEvent({ sessionId: 'cs_f', created: 1_000 })),
      failed({ sessionId: 'cs_f', created: 2_000 }),
    ];
    expect(attendees(rows).map((a) => [a.sessionId, a.state])).toEqual([
      ['cs_f', 'paid'],
    ]);
  });

  it('ignores a failure of a checkout that is out of scope, and keeps failures of other sessions', () => {
    const rows = [
      failed({
        sessionId: 'cs_lesson',
        paymentLink: 'plink_lesson',
        workshop: null,
      }),
      failed({ sessionId: 'cs_f2' }),
    ];
    expect(attendees(rows).map((a) => [a.sessionId, a.state])).toEqual([
      ['cs_f2', 'failed'],
    ]);
  });

  it('never lists the failure itself as unmatched money', () => {
    const rows = [failed({ sessionId: 'cs_f', paymentIntent: 'pi_f' })];
    expect(viewIn(rows).unmatched).toEqual([]);
  });
});
