import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type EmailLogEvent } from '../../src/email/ports';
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

const logRow = (
  seq: number,
  event: EmailLogEvent['event'] = 'claimed',
): EmailLogEvent => ({
  sessionId: 'cs_1',
  kind: 'confirmation',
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
      {
        session_id: 'cs_1',
        kind: 'organiser-notice',
        created_at: NOW_MS / 1000,
      },
    ]);
  });

  it('is one row of each kind when the same event arrives twice', async () => {
    const event = bookingEvent({ sessionId: 'cs_1', eventId: 'evt_a' });
    expect(await recordEvent(ledger(), event, NOW_MS)).toBe('inserted');
    expect(await recordEvent(ledger(), event, NOW_MS)).toBe('duplicate');
    expect(await count('email_outbox')).toBe(2);
  });

  it('is one row of each kind for two different events of one payment', async () => {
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
    expect(await count('email_outbox')).toBe(2);
  });

  it('is one row of each kind for each of two payments', async () => {
    await recordEvent(ledger(), bookingEvent({ sessionId: 'cs_1' }), NOW_MS);
    await recordEvent(ledger(), bookingEvent({ sessionId: 'cs_2' }), NOW_MS);
    expect(await count('email_outbox')).toBe(4);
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

describe('migration 0005 on a database that already holds email rows', () => {
  const MIGRATION = '0005_email_organiser_notice.sql';

  async function atMigration0004() {
    await database.db.prepare('DROP TABLE IF EXISTS email_log').run();
    await database.db.prepare('DROP TABLE IF EXISTS email_outbox').run();
    await database.db.prepare('DROP TABLE IF EXISTS payment_events').run();
    await database.db.prepare('DROP TABLE IF EXISTS reconcile_runs').run();
    for (const file of migrationFiles().filter((f) => f < MIGRATION)) {
      for (const statement of statementsOf(migrationSql(file))) {
        await database.db.prepare(statement).run();
      }
    }
  }
  const apply0005 = async () => {
    for (const statement of statementsOf(migrationSql(MIGRATION))) {
      await database.db.prepare(statement).run();
    }
  };
  const triggerNames = async () =>
    (
      await database.db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'trigger'")
        .all()
    ).results
      .map((row) => (row as { name: string }).name)
      .sort();

  it('loses no row, keeps every id, and explains every old booking as skipped for good', async () => {
    await atMigration0004();
    await recordEvent(ledger(), bookingEvent({ sessionId: 'cs_1' }), 5_000_000);
    await recordEvent(ledger(), bookingEvent({ sessionId: 'cs_2' }), 6_000_000);
    await store().append(logRow(1));
    await store().append(logRow(2, 'sent'));
    const outboxBefore = await rowsIn('email_outbox');
    const logBefore = await rowsIn('email_log');
    const paymentsBefore = await rowsIn('payment_events');

    await apply0005();

    const outboxAfter = (await rowsIn('email_outbox')) as {
      id: number;
      kind: string;
    }[];
    expect(outboxAfter.slice(0, outboxBefore.length)).toEqual(outboxBefore);
    const added = outboxAfter.slice(outboxBefore.length);
    expect(added.map((row) => row.kind)).toEqual([
      'organiser-notice',
      'organiser-notice',
    ]);
    const idsBefore = (outboxBefore as { id: number }[]).map((row) => row.id);
    expect(outboxAfter.slice(0, idsBefore.length).map((row) => row.id)).toEqual(
      idsBefore,
    );
    for (const row of added) {
      expect(row.id).toBeGreaterThan(Math.max(...idsBefore));
    }
    expect((await rowsIn('email_log')).slice(0, logBefore.length)).toEqual(
      logBefore,
    );
    expect(await rowsIn('payment_events')).toEqual(paymentsBefore);

    const skipped = (await store().events()).filter(
      (event) => event.kind === 'organiser-notice',
    );
    expect(skipped).toHaveLength(2);
    for (const event of skipped) {
      expect(event).toMatchObject({
        seq: 1,
        event: 'skipped',
        reason: 'before-notice',
        providerId: null,
      });
      expect(event.at).toBeGreaterThan(1_700_000_000);
    }
    expect(skipped.map((event) => event.sessionId).sort()).toEqual([
      'cs_1',
      'cs_2',
    ]);
  });

  it('keeps the numbering going, so the next row is not a reused id', async () => {
    await atMigration0004();
    for (const id of ['cs_1', 'cs_2', 'cs_3']) {
      await recordEvent(ledger(), bookingEvent({ sessionId: id }), NOW_MS);
    }
    const idsOf = async () =>
      (
        (await rowsIn('email_outbox')) as {
          id: number;
          session_id: string;
          kind: string;
        }[]
      ).map((row) => ({ id: row.id, session: row.session_id, kind: row.kind }));
    const before = await idsOf();
    expect(before.map((row) => row.id)).toEqual([1, 2, 3]);

    await apply0005();
    const afterMigration = await idsOf();
    expect(afterMigration.filter((row) => row.kind === 'confirmation')).toEqual(
      before,
    );

    await recordEvent(ledger(), bookingEvent({ sessionId: 'cs_4' }), NOW_MS);
    const final = await idsOf();
    const fresh = final.filter((row) => row.session === 'cs_4');
    expect(fresh).toHaveLength(2);
    const highest = Math.max(...afterMigration.map((row) => row.id));
    for (const row of fresh) expect(row.id).toBeGreaterThan(highest);
    expect(new Set(final.map((row) => row.id)).size).toBe(final.length);
  });

  it('is applied with the same triggers as before, and the intent trigger writes both kinds', async () => {
    await atMigration0004();
    const before = await triggerNames();
    await apply0005();
    expect(await triggerNames()).toEqual(before);
    await recordEvent(ledger(), bookingEvent({ sessionId: 'cs_new' }), NOW_MS);
    expect(
      (await outbox()).map((row) => (row as { kind: string }).kind),
    ).toEqual(['confirmation', 'organiser-notice']);
    expect(await store().events()).toEqual([]);
  });
});

describe('the organiser notice rows', () => {
  it('lands with the payment once, and a replayed event adds nothing', async () => {
    const event = bookingEvent({ sessionId: 'cs_1', eventId: 'evt_a' });
    await recordEvent(ledger(), event, NOW_MS);
    await recordEvent(ledger(), event, NOW_MS);
    await recordEvent(
      ledger(),
      bookingEvent({
        sessionId: 'cs_1',
        eventId: 'evt_b',
        type: 'checkout.session.async_payment_succeeded',
      }),
      NOW_MS,
    );
    expect(await store().intents()).toEqual([
      { sessionId: 'cs_1', kind: 'confirmation', createdAt: NOW_MS / 1000 },
      { sessionId: 'cs_1', kind: 'organiser-notice', createdAt: NOW_MS / 1000 },
    ]);
  });

  it('refuses a kind outside the two, in both tables', async () => {
    await expect(
      database.db
        .prepare(
          "INSERT INTO email_outbox (session_id, kind, created_at) VALUES ('cs_1', 'refund-notice', 1)",
        )
        .run(),
    ).rejects.toThrow();
    await expect(
      database.db
        .prepare(
          "INSERT INTO email_log (session_id, kind, seq, event, at) VALUES ('cs_1', 'refund-notice', 1, 'claimed', 1)",
        )
        .run(),
    ).rejects.toThrow();
  });

  it('stores a log row of its own for the notice, apart from the confirmation', async () => {
    const s = store();
    const notice = { ...logRow(1), kind: 'organiser-notice' as const };
    expect(await s.append(logRow(1))).toBe('inserted');
    expect(await s.append(notice)).toBe('inserted');
    expect(await s.append({ ...notice, event: 'sent' })).toBe('taken');
    expect(await count('email_log')).toBe(2);
  });
});

describe('the unique key on the outbox', () => {
  it('refuses a second intent for one session and kind', async () => {
    await recordEvent(ledger(), bookingEvent({ sessionId: 'cs_1' }), NOW_MS);
    for (const kind of ['confirmation', 'organiser-notice']) {
      await expect(
        database.db
          .prepare(
            `INSERT INTO email_outbox (session_id, kind, created_at) VALUES ('cs_1', '${kind}', 1)`,
          )
          .run(),
      ).rejects.toThrow();
    }
    expect(await count('email_outbox')).toBe(2);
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
      { sessionId: 'cs_1', kind: 'confirmation', createdAt: NOW_MS / 1000 },
      { sessionId: 'cs_1', kind: 'organiser-notice', createdAt: NOW_MS / 1000 },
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
    await store().append({ ...logRow(1), kind: 'organiser-notice' });
  });

  it.each(Object.keys(rows))(
    '%s refuses to change a notice row, one at a time, with the old row intact',
    async (table) => {
      const before = await rowsIn(table);
      await expect(
        database.db
          .prepare(
            `UPDATE ${table} SET ${table === 'email_outbox' ? 'created_at' : 'at'} = 0 WHERE kind = 'organiser-notice'`,
          )
          .run(),
      ).rejects.toThrow(/append-only/);
      await expect(
        database.db
          .prepare(`DELETE FROM ${table} WHERE kind = 'organiser-notice'`)
          .run(),
      ).rejects.toThrow(/append-only/);
      expect(await rowsIn(table)).toEqual(before);
    },
  );

  it('refuses a REPLACE of a notice row in either table, with the old row intact', async () => {
    const outboxBefore = await outbox();
    const logBefore = await store().events();
    for (const sql of [
      "INSERT OR REPLACE INTO email_outbox (session_id, kind, created_at) VALUES ('cs_1', 'organiser-notice', 99)",
      "REPLACE INTO email_outbox (id, session_id, kind, created_at) VALUES (2, 'cs_9', 'organiser-notice', 99)",
      "INSERT OR REPLACE INTO email_log (session_id, kind, seq, event, at) VALUES ('cs_1', 'organiser-notice', 1, 'sent', 99)",
      "REPLACE INTO email_log (id, session_id, kind, seq, event, at) VALUES (2, 'cs_9', 'organiser-notice', 7, 'sent', 99)",
    ]) {
      await expect(database.db.prepare(sql).run()).rejects.toThrow(
        /append-only/,
      );
    }
    expect(await outbox()).toEqual(outboxBefore);
    expect(await store().events()).toEqual(logBefore);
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
