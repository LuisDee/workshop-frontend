import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  blockNetwork,
  d1Ledger,
  migrationFiles,
  migrationSql,
  statementsOf,
  openDatabase,
  rowOf,
  sessionEvent,
  refundEvent,
  viewIn,
  type TestDatabase,
} from './support/record';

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

const count = async () =>
  (
    await database.db
      .prepare('SELECT count(*) AS n FROM payment_events')
      .first<{ n: number }>()
  )?.n;

describe('the network is off', () => {
  it('a test that reaches for fetch fails, so a green run did not need the network', () => {
    expect(() => fetch('https://api.stripe.com/v1/events')).toThrow(
      /network is off/,
    );
  });
});

describe('the migrations', () => {
  it('are applied in order, and the second only adds the two columns', () => {
    expect(migrationFiles()).toEqual([
      '0001_payment_events.sql',
      '0002_payment_scope.sql',
      '0003_reconcile_runs.sql',
      '0004_email_outbox.sql',
      '0005_email_organiser_notice.sql',
      '0006_email_corrections.sql',
    ]);
    expect(statementsOf(migrationSql('0002_payment_scope.sql'))).toEqual([
      'ALTER TABLE payment_events ADD COLUMN mode TEXT;',
      'ALTER TABLE payment_events ADD COLUMN workshop TEXT;',
    ]);
  });

  it('leave a row for another product stored, with the mode and label as Stripe gave them', async () => {
    const ledger = d1Ledger(database);
    const row = rowOf(
      sessionEvent({ sessionId: 'cs_x', mode: 'setup', workshop: null }),
    );
    expect(await ledger.append(row)).toBe('inserted');
    expect(await ledger.all()).toMatchObject([
      { mode: 'setup', workshop: null },
    ]);
    await expect(
      database.db
        .prepare("UPDATE payment_events SET workshop = 'wk-test'")
        .run(),
    ).rejects.toThrow(/append-only/);
  });
});

describe('a row stored without a mode', () => {
  it('reads back without one, so it is never taken for a payment', async () => {
    const ledger = d1Ledger(database);
    const row = { ...rowOf(sessionEvent({ sessionId: 'cs_old' })), mode: null };
    expect(await ledger.append(row)).toBe('inserted');
    expect(await ledger.all()).toMatchObject([{ mode: null }]);
    expect(viewIn(await ledger.all()).attendees).toEqual([]);
  });
});

describe('the payment record stores each Stripe event once', () => {
  it('stores a payment and reads it back with the buyer as Stripe gave it', async () => {
    const ledger = d1Ledger(database);
    const row = rowOf(sessionEvent({ sessionId: 'cs_1', instagram: '@ana' }));
    expect(await ledger.append(row)).toBe('inserted');
    expect(await ledger.all()).toEqual([row]);
  });

  it('answers duplicate for the same event id and stores no second row', async () => {
    const ledger = d1Ledger(database);
    const row = rowOf(sessionEvent());
    await ledger.append(row);
    expect(await ledger.append(row)).toBe('duplicate');
    expect(await count()).toBe(1);
  });

  it('answers duplicate for a twin event, a new event id for the same session and type', async () => {
    const ledger = d1Ledger(database);
    await ledger.append(
      rowOf(sessionEvent({ sessionId: 'cs_1', eventId: 'evt_a' })),
    );
    const twin = rowOf(sessionEvent({ sessionId: 'cs_1', eventId: 'evt_b' }));
    expect(await ledger.append(twin)).toBe('duplicate');
    expect(await count()).toBe(1);
  });

  it('keeps both states when a refund is updated with a new status', async () => {
    const ledger = d1Ledger(database);
    const base = { refundId: 're_1', paymentIntent: 'pi_1' };
    await ledger.append(
      rowOf(
        refundEvent({ ...base, type: 'refund.created', status: 'pending' }),
      ),
    );
    expect(
      await ledger.append(
        rowOf(
          refundEvent({ ...base, type: 'refund.updated', status: 'succeeded' }),
        ),
      ),
    ).toBe('inserted');
    expect(await count()).toBe(2);
  });

  it('ends in exactly one row when the same delivery arrives twenty times at once', async () => {
    const ledger = d1Ledger(database);
    const row = rowOf(sessionEvent());
    const outcomes = await Promise.all(
      Array.from({ length: 20 }, () => ledger.append(row)),
    );
    expect(outcomes.filter((o) => o === 'inserted')).toHaveLength(1);
    expect(outcomes.filter((o) => o === 'duplicate')).toHaveLength(19);
    expect(await count()).toBe(1);
  });

  it('ends in exactly one row when twin events arrive at once', async () => {
    const ledger = d1Ledger(database);
    const outcomes = await Promise.all(
      ['evt_a', 'evt_b', 'evt_c', 'evt_d'].map((eventId) =>
        ledger.append(rowOf(sessionEvent({ sessionId: 'cs_1', eventId }))),
      ),
    );
    expect(outcomes.filter((o) => o === 'inserted')).toHaveLength(1);
    expect(await count()).toBe(1);
  });
});

describe('the payment record cannot be changed or emptied', () => {
  const seed = async () => {
    await d1Ledger(database).append(
      rowOf(sessionEvent({ sessionId: 'cs_1', eventId: 'evt_keep' })),
    );
  };

  it.each([
    [
      'UPDATE',
      "UPDATE payment_events SET amount = 1 WHERE event_id = 'evt_keep'",
    ],
    ['DELETE', "DELETE FROM payment_events WHERE event_id = 'evt_keep'"],
    ['DELETE of everything', 'DELETE FROM payment_events'],
    [
      'UPDATE OR REPLACE',
      "UPDATE OR REPLACE payment_events SET event_id = 'evt_other' WHERE event_id = 'evt_keep'",
    ],
  ])('refuses %s and the row stays', async (_name, sql) => {
    await seed();
    await expect(database.db.prepare(sql).run()).rejects.toThrow(/append-only/);
    expect(await count()).toBe(1);
  });

  it.each([
    [
      'INSERT OR REPLACE on the event id',
      `INSERT OR REPLACE INTO payment_events (event_id, object_id, object_key, event_type, kind, amount, currency, status, event_created, stored_at)
       VALUES ('evt_keep', 'cs_9', 'cs_9', 'checkout.session.completed', 'payment', 1, 'usd', 'paid', 1, 1)`,
    ],
    [
      'REPLACE INTO on the object and type',
      `REPLACE INTO payment_events (event_id, object_id, object_key, event_type, kind, amount, currency, status, event_created, stored_at)
       VALUES ('evt_new', 'cs_1', 'cs_1', 'checkout.session.completed', 'payment', 1, 'usd', 'paid', 1, 1)`,
    ],
    [
      'INSERT OR REPLACE on the row id',
      `INSERT OR REPLACE INTO payment_events (id, event_id, object_id, object_key, event_type, kind, amount, currency, status, event_created, stored_at)
       VALUES (1, 'evt_new', 'cs_9', 'cs_9', 'checkout.session.completed', 'payment', 1, 'usd', 'paid', 1, 1)`,
    ],
  ])('refuses %s and the old row survives untouched', async (_name, sql) => {
    await seed();
    const stored = async () =>
      (await database.db.prepare('SELECT * FROM payment_events').all()).results;
    const before = await stored();
    await expect(database.db.prepare(sql).run()).rejects.toThrow(/append-only/);
    expect(before).toHaveLength(1);
    expect(await stored()).toEqual(before);
  });

  it('refuses a kind the code does not know', async () => {
    await expect(
      database.db
        .prepare(
          `INSERT INTO payment_events (event_id, object_id, object_key, event_type, kind, amount, currency, status, event_created, stored_at)
           VALUES ('e', 'o', 'o', 't', 'bogus', 1, 'usd', 'x', 1, 1)`,
        )
        .run(),
    ).rejects.toThrow(/CHECK/);
  });

  it('still accepts a plain new row after a refused replace', async () => {
    await seed();
    await expect(
      database.db.prepare('DELETE FROM payment_events').run(),
    ).rejects.toThrow();
    expect(
      await d1Ledger(database).append(
        rowOf(sessionEvent({ sessionId: 'cs_2' })),
      ),
    ).toBe('inserted');
    expect(await count()).toBe(2);
  });
});
