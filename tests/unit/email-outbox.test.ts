import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EMAIL_KIND, type EmailLogEvent } from '../../src/email/ports';
import { createD1EmailStore } from '../../src/email/store';
import { recordEvent } from '../../src/record/ingest';
import {
  NOW_MS,
  blockNetwork,
  chargeRefundedEvent,
  d1Ledger,
  disputeEvent,
  migrationFiles,
  migrationSql,
  openDatabase,
  refundEvent,
  sessionEvent,
  statementsOf,
  type TestDatabase,
} from './support/record';
import { bookingEvent } from './support/email';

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

const ledger = () => d1Ledger(database);
const store = () => createD1EmailStore(database.db);

const outbox = async () =>
  (
    await database.db
      .prepare(
        'SELECT session_id, kind, created_at FROM email_outbox ORDER BY id',
      )
      .all()
  ).results;

const rowsIn = async (table: string) =>
  (await database.db.prepare(`SELECT * FROM ${table}`).all()).results;

const count = async (table: string) =>
  (
    await database.db
      .prepare(`SELECT count(*) AS n FROM ${table}`)
      .first<{ n: number }>()
  )?.n;

const logRow = (seq: number, event: EmailLogEvent['event'] = 'claimed') => ({
  sessionId: 'cs_1',
  kind: EMAIL_KIND,
  seq,
  event,
  at: 1000,
  providerId: null,
  reason: null,
});

describe('the intent to email is written with the payment', () => {
  it('lands in the same statement as the payment row, with the time in seconds', async () => {
    await recordEvent(ledger(), bookingEvent({ sessionId: 'cs_1' }), NOW_MS);
    expect(await outbox()).toEqual([
      { session_id: 'cs_1', kind: 'confirmation', created_at: NOW_MS / 1000 },
    ]);
  });

  it('is one row when the same event arrives twice', async () => {
    const event = bookingEvent({ sessionId: 'cs_1', eventId: 'evt_a' });
    expect(await recordEvent(ledger(), event, NOW_MS)).toBe('inserted');
    expect(await recordEvent(ledger(), event, NOW_MS)).toBe('duplicate');
    expect(await count('email_outbox')).toBe(1);
  });

  it('is one row for two different events of one payment', async () => {
    await recordEvent(
      ledger(),
      bookingEvent({ sessionId: 'cs_1', eventId: 'evt_a' }),
      NOW_MS,
    );
    expect(
      await recordEvent(
        ledger(),
        bookingEvent({
          sessionId: 'cs_1',
          eventId: 'evt_b',
          type: 'checkout.session.async_payment_succeeded',
        }),
        NOW_MS,
      ),
    ).toBe('inserted');
    expect(await count('payment_events')).toBe(2);
    expect(await count('email_outbox')).toBe(1);
  });

  it('is one row each for two payments', async () => {
    await recordEvent(ledger(), bookingEvent({ sessionId: 'cs_1' }), NOW_MS);
    await recordEvent(ledger(), bookingEvent({ sessionId: 'cs_2' }), NOW_MS);
    expect(await count('email_outbox')).toBe(2);
  });

  it('is not written when the payment row is refused', async () => {
    await expect(
      database.db
        .prepare(
          `INSERT INTO payment_events
            (event_id, object_id, object_key, event_type, kind, session_id,
             amount, currency, status, event_created, stored_at)
           VALUES ('evt_x', 'cs_x', 'cs_x', 'checkout.session.completed',
                   'not-a-kind', 'cs_x', 1, 'usd', 'paid', 1, 1)`,
        )
        .run(),
    ).rejects.toThrow();
    expect(await count('payment_events')).toBe(0);
    expect(await count('email_outbox')).toBe(0);
  });

  it('is not written for a payment that failed, a refund, a dispute or a refund snapshot', async () => {
    const l = ledger();
    await recordEvent(
      l,
      sessionEvent({
        sessionId: 'cs_f',
        type: 'checkout.session.async_payment_failed',
      }),
      NOW_MS,
    );
    await recordEvent(l, refundEvent({ paymentIntent: 'pi_1' }), NOW_MS);
    await recordEvent(l, disputeEvent({ paymentIntent: 'pi_1' }), NOW_MS);
    await recordEvent(
      l,
      chargeRefundedEvent({ paymentIntent: 'pi_1' }),
      NOW_MS,
    );
    expect(await count('payment_events')).toBe(4);
    expect(await count('email_outbox')).toBe(0);
  });

  it('gives payment_events no column of its own for the email', async () => {
    const { results } = await database.db
      .prepare('PRAGMA table_info(payment_events)')
      .all();
    expect(results.map((column) => (column as { name: string }).name)).toEqual([
      'id',
      'event_id',
      'object_id',
      'object_key',
      'event_type',
      'kind',
      'session_id',
      'payment_intent',
      'charge_id',
      'customer_id',
      'payment_link_id',
      'amount',
      'currency',
      'status',
      'buyer_name',
      'buyer_email',
      'instagram',
      'event_created',
      'stored_at',
      'mode',
      'workshop',
    ]);
  });
});

describe('payments stored before the migration', () => {
  it('get an intent when the migration runs, one per session, at the first time stored', async () => {
    await database.db.prepare('DROP TABLE IF EXISTS email_log').run();
    await database.db.prepare('DROP TABLE IF EXISTS email_outbox').run();
    await database.db.prepare('DROP TABLE IF EXISTS payment_events').run();
    await database.db.prepare('DROP TABLE IF EXISTS reconcile_runs').run();
    for (const file of migrationFiles().filter((f) => f < '0004')) {
      for (const statement of statementsOf(migrationSql(file))) {
        await database.db.prepare(statement).run();
      }
    }
    await recordEvent(
      ledger(),
      bookingEvent({ sessionId: 'cs_old', eventId: 'evt_1' }),
      5_000_000,
    );
    await recordEvent(
      ledger(),
      bookingEvent({
        sessionId: 'cs_old',
        eventId: 'evt_2',
        type: 'checkout.session.async_payment_succeeded',
      }),
      9_000_000,
    );
    await recordEvent(
      ledger(),
      sessionEvent({
        sessionId: 'cs_fail',
        type: 'checkout.session.async_payment_failed',
      }),
      5_000_000,
    );
    for (const statement of statementsOf(
      migrationSql('0004_email_outbox.sql'),
    )) {
      await database.db.prepare(statement).run();
    }
    expect(await outbox()).toEqual([
      { session_id: 'cs_old', kind: 'confirmation', created_at: 5000 },
    ]);
  });
});

describe('the unique key on the outbox', () => {
  it('refuses a second intent for one session and kind', async () => {
    await recordEvent(ledger(), bookingEvent({ sessionId: 'cs_1' }), NOW_MS);
    await expect(
      database.db
        .prepare(
          "INSERT INTO email_outbox (session_id, kind, created_at) VALUES ('cs_1', 'confirmation', 1)",
        )
        .run(),
    ).rejects.toThrow();
    expect(await count('email_outbox')).toBe(1);
  });
});

describe('the email log', () => {
  it('stores a row and answers taken for the same session, kind and seq', async () => {
    const s = store();
    expect(await s.append(logRow(1))).toBe('inserted');
    expect(await s.append({ ...logRow(1), event: 'sent' })).toBe('taken');
    expect(await s.append(logRow(2, 'sent'))).toBe('inserted');
    expect(await s.events()).toEqual([logRow(1), logRow(2, 'sent')]);
    expect(await count('email_log')).toBe(2);
  });

  it('lets only one of many racing appends take a seq', async () => {
    const s = store();
    const results = await Promise.all(
      Array.from({ length: 8 }, () => s.append(logRow(1))),
    );
    expect(results.filter((r) => r === 'inserted')).toHaveLength(1);
    expect(await count('email_log')).toBe(1);
  });

  it('refuses a row with an event outside the list', async () => {
    await expect(
      database.db
        .prepare(
          "INSERT INTO email_log (session_id, kind, seq, event, at) VALUES ('cs_1', 'confirmation', 1, 'delivered', 1)",
        )
        .run(),
    ).rejects.toThrow();
  });

  it('reads the stored intents back', async () => {
    await recordEvent(ledger(), bookingEvent({ sessionId: 'cs_1' }), NOW_MS);
    expect(await store().intents()).toEqual([
      { sessionId: 'cs_1', kind: EMAIL_KIND, createdAt: NOW_MS / 1000 },
    ]);
  });
});

describe('both tables are insert-only', () => {
  const rows = {
    email_outbox: 'session_id',
    email_log: 'session_id',
  } as const;

  beforeEach(async () => {
    await recordEvent(ledger(), bookingEvent({ sessionId: 'cs_1' }), NOW_MS);
    await store().append(logRow(1));
  });

  it.each(Object.keys(rows))(
    '%s refuses an UPDATE, with the old row intact',
    async (table) => {
      const before = await rowsIn(table);
      await expect(
        database.db.prepare(`UPDATE ${table} SET session_id = 'cs_2'`).run(),
      ).rejects.toThrow(/append-only/);
      expect(await rowsIn(table)).toEqual(before);
    },
  );

  it.each(Object.keys(rows))(
    '%s refuses a DELETE, with the old row intact',
    async (table) => {
      const before = await rowsIn(table);
      await expect(
        database.db.prepare(`DELETE FROM ${table}`).run(),
      ).rejects.toThrow(/append-only/);
      expect(await rowsIn(table)).toEqual(before);
    },
  );

  it('email_outbox refuses a REPLACE of its row, with the old row intact', async () => {
    const before = await outbox();
    await expect(
      database.db
        .prepare(
          "INSERT OR REPLACE INTO email_outbox (session_id, kind, created_at) VALUES ('cs_1', 'confirmation', 99)",
        )
        .run(),
    ).rejects.toThrow(/append-only/);
    await expect(
      database.db
        .prepare(
          "REPLACE INTO email_outbox (id, session_id, kind, created_at) VALUES (1, 'cs_9', 'confirmation', 99)",
        )
        .run(),
    ).rejects.toThrow(/append-only/);
    expect(await outbox()).toEqual(before);
  });

  it('email_log refuses a REPLACE of its row, with the old row intact', async () => {
    const before = await store().events();
    await expect(
      database.db
        .prepare(
          "INSERT OR REPLACE INTO email_log (session_id, kind, seq, event, at) VALUES ('cs_1', 'confirmation', 1, 'sent', 99)",
        )
        .run(),
    ).rejects.toThrow(/append-only/);
    await expect(
      database.db
        .prepare(
          "REPLACE INTO email_log (id, session_id, kind, seq, event, at) VALUES (1, 'cs_9', 'confirmation', 7, 'sent', 99)",
        )
        .run(),
    ).rejects.toThrow(/append-only/);
    expect(await store().events()).toEqual(before);
  });
});
