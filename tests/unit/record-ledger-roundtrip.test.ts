import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  chargeRefundedEvent,
  d1Ledger,
  disputeEvent,
  openDatabase,
  refundEvent,
  rowOf,
  sessionEvent,
  type TestDatabase,
} from './support/record';

let database: TestDatabase;

beforeAll(async () => {
  database = await openDatabase();
}, 60_000);
afterAll(async () => {
  await database.dispose();
});
beforeEach(async () => {
  await database.reset();
});

describe('a row read back from the hosted record', () => {
  it.each([
    ['a payment', () => sessionEvent({ sessionId: 'cs_paid' })],
    [
      'a failed payment',
      () =>
        sessionEvent({
          type: 'checkout.session.async_payment_failed',
          sessionId: 'cs_failed',
        }),
    ],
    ['a refund', () => refundEvent({ refundId: 're_one' })],
    ['a refunded charge', () => chargeRefundedEvent()],
    ['a dispute', () => disputeEvent()],
  ])('is exactly the row that was written for %s', async (_name, make) => {
    const ledger = d1Ledger(database);
    const row = rowOf(make());
    await ledger.append(row);
    expect(await ledger.all()).toStrictEqual([row]);
  });

  it('names a payment stored without a session id by its object id', async () => {
    await database.db
      .prepare(
        `INSERT INTO payment_events
          (event_id, object_id, object_key, event_type, kind, amount, currency, status, event_created, stored_at)
         VALUES ('evt_old', 'cs_old', 'cs_old', 'checkout.session.completed', 'payment', 6500, 'usd', 'paid', 100, 200)`,
      )
      .run();
    const rows = await d1Ledger(database).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'payment', sessionId: 'cs_old' });
  });
});
