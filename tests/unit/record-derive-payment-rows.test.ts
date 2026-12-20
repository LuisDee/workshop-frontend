import { describe, expect, it } from 'vitest';
import {
  disputeEvent,
  refundEvent,
  rowOf,
  sessionEvent,
  viewIn,
} from './support/record';

describe('a ledger that holds every kind of checkout row next to money rows', () => {
  const rows = [
    rowOf(sessionEvent({ sessionId: 'cs_a', amount: 6500 })),
    rowOf(
      refundEvent({ refundId: 're_a', paymentIntent: 'pi_cs_a', amount: 2000 }),
    ),
    rowOf(
      sessionEvent({
        sessionId: 'cs_fail',
        type: 'checkout.session.async_payment_failed',
        paymentStatus: 'unpaid',
      }),
    ),
    rowOf(
      sessionEvent({
        sessionId: 'cs_lesson',
        paymentLink: 'plink_lesson',
        workshop: null,
        amount: 9000,
      }),
    ),
    rowOf(
      refundEvent({
        refundId: 're_l',
        paymentIntent: 'pi_cs_lesson',
        amount: 9000,
      }),
    ),
    rowOf(
      sessionEvent({
        sessionId: 'cs_lesson_fail',
        type: 'checkout.session.async_payment_failed',
        paymentStatus: 'unpaid',
        paymentLink: 'plink_lesson',
        workshop: null,
      }),
    ),
    rowOf(
      sessionEvent({
        sessionId: 'cs_setup',
        mode: 'setup',
        paymentIntent: null,
      }),
    ),
    rowOf(
      disputeEvent({
        disputeId: 'dp_x',
        paymentIntent: 'pi_unknown',
      }),
    ),
  ];

  const expected = {
    attendees: [
      {
        sessionId: 'cs_a',
        paidAmount: 6500,
        refundedAmount: 2000,
        state: 'part_refunded',
      },
      {
        sessionId: 'cs_fail',
        paidAmount: 0,
        refundedAmount: 0,
        state: 'failed',
      },
    ],
    unmatched: [
      { kind: 'dispute', objectId: 'dp_x', amount: 6500 },
      { kind: 'refund', objectId: 're_l', amount: 9000 },
    ],
  };

  const summary = (list: typeof rows) => {
    const view = viewIn(list);
    return {
      attendees: view.attendees.map((a) => ({
        sessionId: a.sessionId,
        paidAmount: a.paidAmount,
        refundedAmount: a.refundedAmount,
        state: a.state,
      })),
      unmatched: view.unmatched.map((u) => ({
        kind: u.kind,
        objectId: u.objectId,
        amount: u.amount,
      })),
    };
  };

  it('lists the paid place, the failed place and only the money that ties to no place', () => {
    expect(summary(rows)).toEqual(expected);
  });

  it('shows the same view whatever order the events arrived in', () => {
    expect(summary([...rows].reverse())).toEqual(expected);
  });
});
