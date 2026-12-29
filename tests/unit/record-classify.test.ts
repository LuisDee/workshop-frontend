import { describe, expect, it } from 'vitest';
import { UnreadableEvent, classify } from '../../src/record/classify';
import { HANDLED_EVENTS } from '../../src/record/events';
import {
  NOW_MS,
  chargeRefundedEvent,
  disputeEvent,
  refundEvent,
  sessionEvent,
} from './support/record';

type Event = Parameters<typeof classify>[0];
const record = (event: unknown) => {
  const result = classify(event as Event, NOW_MS);
  if (result.action !== 'record') throw new Error('expected a row');
  return result.row;
};

describe('which Stripe events become a row', () => {
  it('records a paid checkout with the buyer, the link and the amount', () => {
    expect(
      record(
        sessionEvent({
          sessionId: 'cs_1',
          eventId: 'evt_1',
          instagram: '@ana',
          created: 1234,
        }),
      ),
    ).toEqual({
      kind: 'payment',
      eventId: 'evt_1',
      objectId: 'cs_1',
      objectKey: 'cs_1',
      eventType: 'checkout.session.completed',
      sessionId: 'cs_1',
      paymentIntent: 'pi_cs_1',
      chargeId: null,
      customerId: null,
      paymentLinkId: 'plink_early',
      mode: 'payment',
      workshop: 'wk-test',
      amount: 6500,
      currency: 'usd',
      status: 'paid',
      buyerName: 'Ana Dancer',
      buyerEmail: 'ana@example.test',
      instagram: '@ana',
      eventCreated: 1234,
      storedAt: NOW_MS,
    });
  });

  it('keeps the mode and the workshop label as Stripe gave them, and null when Stripe gave none', () => {
    expect(
      record(sessionEvent({ mode: 'setup', workshop: 'wk-other' })),
    ).toMatchObject({ mode: 'setup', workshop: 'wk-other' });
    expect(record(sessionEvent({ workshop: null }))).toMatchObject({
      mode: 'payment',
      workshop: null,
    });
    const bare = sessionEvent();
    delete (bare.data.object as Record<string, unknown>).mode;
    delete (bare.data.object as Record<string, unknown>).metadata;
    expect(record(bare)).toMatchObject({ mode: null, workshop: null });
  });

  it('ignores an unpaid checkout, because the async payment event records it later', () => {
    expect(
      classify(sessionEvent({ paymentStatus: 'unpaid' }) as Event, NOW_MS),
    ).toMatchObject({ action: 'ignore' });
  });

  it('ignores an async success that still says unpaid', () => {
    expect(
      classify(
        sessionEvent({
          type: 'checkout.session.async_payment_succeeded',
          paymentStatus: 'unpaid',
        }) as Event,
        NOW_MS,
      ),
    ).toMatchObject({ action: 'ignore' });
  });

  it('reads the payment intent and the link when Stripe expands them', () => {
    const event = sessionEvent({ sessionId: 'cs_1' });
    (event.data.object as Record<string, unknown>).payment_intent = {
      id: 'pi_expanded',
    };
    (event.data.object as Record<string, unknown>).payment_link = {
      id: 'plink_expanded',
    };
    expect(record(event)).toMatchObject({
      paymentIntent: 'pi_expanded',
      paymentLinkId: 'plink_expanded',
    });
  });

  it('keeps the buyer fields empty when Stripe sent none', () => {
    const event = sessionEvent({ name: null, email: null, instagram: null });
    expect(record(event)).toMatchObject({
      buyerName: null,
      buyerEmail: null,
      instagram: null,
    });
  });

  it('records a failed async payment as payment_failed', () => {
    expect(
      record(
        sessionEvent({
          type: 'checkout.session.async_payment_failed',
          paymentStatus: 'unpaid',
        }),
      ),
    ).toMatchObject({ kind: 'payment_failed', status: 'failed' });
  });

  it('keys a refund by its id and its status, so a status change is a new row', () => {
    const pending = record(
      refundEvent({
        refundId: 're_1',
        status: 'pending',
        paymentIntent: 'pi_1',
      }),
    );
    const done = record(
      refundEvent({
        refundId: 're_1',
        status: 'succeeded',
        type: 'refund.updated',
        paymentIntent: 'pi_1',
      }),
    );
    expect(pending).toMatchObject({
      kind: 'refund',
      objectKey: 're_1:pending',
    });
    expect(done).toMatchObject({
      objectKey: 're_1:succeeded',
      objectId: 're_1',
    });
  });

  it('keys a charge refund by the refunded total, so a second refund is a new row', () => {
    expect(
      record(chargeRefundedEvent({ chargeId: 'ch_1', amountRefunded: 2000 })),
    ).toMatchObject({
      kind: 'charge_refunded',
      objectKey: 'ch_1:2000',
      amount: 2000,
      chargeId: 'ch_1',
    });
  });

  it('keys a dispute by its id and its status', () => {
    expect(
      record(disputeEvent({ disputeId: 'dp_1', status: 'under_review' })),
    ).toMatchObject({ kind: 'dispute', objectKey: 'dp_1:under_review' });
  });

  it('ignores an event type it does not handle', () => {
    expect(
      classify(
        { id: 'e', type: 'invoice.paid', created: 1, data: { object: {} } },
        NOW_MS,
      ),
    ).toEqual({ action: 'ignore', reason: 'event type not handled' });
  });

  it.each(HANDLED_EVENTS)(
    'throws, rather than drops, a %s whose object it cannot read',
    (type) => {
      expect(() =>
        classify(
          {
            id: 'evt_bad',
            type,
            created: 1,
            data: {
              object: { id: 5 },
              // A customer edit is read only when the email changed.
              previous_attributes: { email: 'old@example.test' },
            },
          },
          NOW_MS,
        ),
      ).toThrow(UnreadableEvent);
    },
  );

  it('names the event in the error and nothing from the object', () => {
    const event = sessionEvent({ eventId: 'evt_bad', email: 'x@example.test' });
    event.data.object.payment_status = 'nonsense';
    expect(() => classify(event as Event, NOW_MS)).toThrow(
      'unreadable checkout.session.completed event evt_bad',
    );
  });

  it('names the error class so a log line says what failed', () => {
    const event = sessionEvent();
    event.data.object.payment_status = 'nonsense';
    expect(() => classify(event as Event, NOW_MS)).toThrow(
      expect.objectContaining({ name: 'UnreadableEvent', eventId: event.id }),
    );
  });

  it('says why an unpaid checkout is ignored', () => {
    expect(
      classify(sessionEvent({ paymentStatus: 'unpaid' }) as Event, NOW_MS),
    ).toEqual({
      action: 'ignore',
      reason: 'unpaid, waiting for async payment',
    });
  });

  it('records a checkout with no buyer details, no custom fields and no currency', () => {
    const event = sessionEvent({ paymentIntent: null, amount: 0 });
    const object = event.data.object as Record<string, unknown>;
    delete object.customer_details;
    delete object.custom_fields;
    delete object.currency;
    expect(record(event)).toMatchObject({
      buyerName: null,
      buyerEmail: null,
      instagram: null,
      currency: '',
    });
  });

  it('refuses a payment-mode checkout with no total instead of reading it as free', () => {
    const event = sessionEvent();
    delete (event.data.object as Record<string, unknown>).amount_total;
    expect(() => classify(event as Event, NOW_MS)).toThrow(UnreadableEvent);
  });

  it('takes the Instagram handle from the field keyed instagram and no other', () => {
    const event = sessionEvent();
    (event.data.object as Record<string, unknown>).custom_fields = [
      { key: 'dietary', type: 'text', text: { value: 'none' } },
      { key: 'instagram', type: 'text', text: { value: '@picked' } },
    ];
    expect(record(event)).toMatchObject({ instagram: '@picked' });
  });

  it('leaves the handle empty when the field has no value or a different key', () => {
    const empty = sessionEvent();
    (empty.data.object as Record<string, unknown>).custom_fields = [
      { key: 'instagram', type: 'text', text: null },
    ];
    const other = sessionEvent();
    (other.data.object as Record<string, unknown>).custom_fields = [
      { key: 'dietary', type: 'text', text: { value: 'none' } },
    ];
    expect([record(empty), record(other)]).toMatchObject([
      { instagram: null },
      { instagram: null },
    ]);
  });

  it('records the refunded status of a charge refund', () => {
    expect(record(chargeRefundedEvent())).toMatchObject({
      status: 'refunded',
      eventType: 'charge.refunded',
    });
  });
});
