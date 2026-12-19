import { describe, expect, it } from 'vitest';
import type { AppendResult, Ledger } from '../../src/record/ledger';
import type { Row } from '../../src/record/row';
import {
  OTHER_SECRET,
  harness,
  refundEvent,
  sessionEvent,
  signedRequest,
} from './support/record';

/**
 * What the owner greps in the ops log and what Stripe reads in the reply.
 * Each case drives the handler with a real signed request and asserts the
 * whole log line, because a missing field or a blank outcome is an alert the
 * owner never sees.
 */

const memoryLedger = (result: AppendResult = 'inserted') => {
  const appended: Row[] = [];
  const ledger: Ledger = {
    append: (row) => {
      appended.push(row);
      return Promise.resolve(result);
    },
    all: () => Promise.resolve(appended),
  };
  return { ledger, appended };
};

const throwingLedger = (): Ledger => ({
  append: () => Promise.reject(new Error('D1 is down')),
  all: () => Promise.resolve([]),
});

const textOf = async (response: Response) => response.text();

describe('the webhook is called the wrong way', () => {
  it('answers a GET with 405, says POST is allowed, and writes nothing to the log', async () => {
    const { ledger, appended } = memoryLedger();
    const h = harness(ledger);
    const response = await h.handler(
      new Request('https://example.test/api/stripe/webhook'),
    );
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('POST');
    expect((await textOf(response)).length).toBeGreaterThan(0);
    expect(h.logs).toEqual([]);
    expect(appended).toEqual([]);
  });
});

describe('the Worker has no usable signing secret', () => {
  for (const [label, secret] of [
    ['no secret at all', undefined],
    ['an empty secret', ''],
  ] as const) {
    it(`answers 500 and logs no-secret for ${label}`, async () => {
      const { ledger, appended } = memoryLedger();
      const h = harness(ledger, { secret });
      const response = await h.deliver(sessionEvent());
      expect(response.status).toBe(500);
      expect((await textOf(response)).length).toBeGreaterThan(0);
      expect(h.logs).toEqual([{ event: 'webhook', outcome: 'no-secret' }]);
      expect(appended).toEqual([]);
    });
  }

  it('an empty secret does not turn a forged request into a bad-signature 400', async () => {
    const h = harness(memoryLedger().ledger, { secret: '' });
    const forged = await signedRequest(sessionEvent(), { secret: '' });
    expect((await h.handler(forged)).status).toBe(500);
  });
});

describe('a request Stripe did not sign', () => {
  const badSignatureLog = [{ event: 'webhook', outcome: 'bad-signature' }];

  it('with no signature header answers 400 and logs bad-signature', async () => {
    const { ledger, appended } = memoryLedger();
    const h = harness(ledger);
    const response = await h.handler(
      new Request('https://example.test/api/stripe/webhook', {
        method: 'POST',
        body: JSON.stringify(sessionEvent()),
      }),
    );
    expect(response.status).toBe(400);
    expect((await textOf(response)).length).toBeGreaterThan(0);
    expect(h.logs).toEqual(badSignatureLog);
    expect(appended).toEqual([]);
  });

  it('with the wrong secret answers 400 and logs bad-signature, with no event detail', async () => {
    const h = harness(memoryLedger().ledger);
    const response = await h.deliver(sessionEvent(), { secret: OTHER_SECRET });
    expect(response.status).toBe(400);
    expect(h.logs).toEqual(badSignatureLog);
  });
});

describe('a signed event the Worker cannot read', () => {
  it('logs reason shape when the event body is not the shape Stripe documents', async () => {
    const { ledger, appended } = memoryLedger();
    const h = harness(ledger);
    const broken = sessionEvent({ eventId: 'evt_shape' });
    broken.data.object.payment_status = 'surprise';
    const response = await h.deliver(broken);
    expect(response.status).toBe(500);
    expect((await textOf(response)).length).toBeGreaterThan(0);
    expect(h.logs).toEqual([
      {
        event: 'webhook',
        outcome: 'unreadable',
        eventId: 'evt_shape',
        eventType: 'checkout.session.completed',
        reason: 'shape',
      },
    ]);
    expect(appended).toEqual([]);
  });

  it('logs reason internal when reading the event fails for any other cause', async () => {
    const { ledger, appended } = memoryLedger();
    const h = harness(ledger);
    // Signed, handled type, but no `data` at all: the classifier fails with a
    // plain TypeError, not the documented UnreadableEvent.
    const headless = {
      id: 'evt_headless',
      object: 'event',
      type: 'refund.created',
      created: 1,
    };
    const response = await h.deliver(headless);
    expect(response.status).toBe(500);
    expect(h.logs).toEqual([
      {
        event: 'webhook',
        outcome: 'unreadable',
        eventId: 'evt_headless',
        eventType: 'refund.created',
        reason: 'internal',
      },
    ]);
    expect(appended).toEqual([]);
  });
});

describe('a signed event the record does not keep', () => {
  it('answers 200 ignored and logs the event id and type', async () => {
    const { ledger, appended } = memoryLedger();
    const h = harness(ledger);
    const response = await h.deliver({
      id: 'evt_other',
      object: 'event',
      type: 'customer.created',
      created: 1,
      data: { object: { id: 'cus_1' } },
    });
    expect(response.status).toBe(200);
    expect(await textOf(response)).toBe('ignored');
    expect(h.logs).toEqual([
      {
        event: 'webhook',
        outcome: 'ignored',
        eventId: 'evt_other',
        eventType: 'customer.created',
      },
    ]);
    expect(appended).toEqual([]);
  });
});

describe('a signed event the record stores', () => {
  for (const result of ['inserted', 'duplicate'] as const) {
    it(`answers 200 ${result} and logs the same word with the event id and type`, async () => {
      const { ledger, appended } = memoryLedger(result);
      const h = harness(ledger);
      const response = await h.deliver(
        refundEvent({ eventId: 'evt_refund', refundId: 're_1' }),
      );
      expect(response.status).toBe(200);
      expect(await textOf(response)).toBe(result);
      expect(h.logs).toEqual([
        {
          event: 'webhook',
          outcome: result,
          eventId: 'evt_refund',
          eventType: 'refund.created',
        },
      ]);
      expect(appended).toHaveLength(1);
    });
  }

  it('answers 500 and logs ledger-error when the store throws', async () => {
    const h = harness(throwingLedger());
    const response = await h.deliver(
      sessionEvent({ eventId: 'evt_fail', email: 'secret@example.test' }),
    );
    expect(response.status).toBe(500);
    expect((await textOf(response)).length).toBeGreaterThan(0);
    expect(h.logs).toEqual([
      {
        event: 'webhook',
        outcome: 'ledger-error',
        eventId: 'evt_fail',
        eventType: 'checkout.session.completed',
      },
    ]);
  });
});
