import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { classify } from '../../src/record/classify';
import { latestEmailChanges } from '../../src/record/derive';
import { CUSTOMER_EVENTS, HANDLED_EVENTS } from '../../src/record/events';
import { recordEvent } from '../../src/record/ingest';
import type { Ledger } from '../../src/record/ledger';
import { BUDGET, runReconcile } from '../../src/record/reconcile';
import type { EmailChangeRow, LedgerEntry } from '../../src/record/row';
import { StripePermissionDenied } from '../../src/stripe/gateway';
import { bookingEvent } from './support/email';
import {
  NOW_MS,
  NOW_S,
  SCOPE,
  blockNetwork,
  customerEvent,
  d1Ledger,
  d1RunLog,
  migrationFiles,
  migrationSql,
  openDatabase,
  sessionEvent,
  statementsOf,
  viewIn,
  type TestDatabase,
} from './support/record';
import {
  MAX_PAGE,
  StrictStripe,
  emptyWorld,
  stripeHas,
} from './support/stripe-reader';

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

const T = NOW_S - 1000;

const edit = (
  options: {
    eventId?: string;
    customerId?: string;
    email?: string | null;
    previous?: string | null;
    created?: number;
  } = {},
) =>
  customerEvent({
    customerId: options.customerId ?? 'cus_1',
    email: options.email === undefined ? 'new@example.com' : options.email,
    previous: {
      email:
        options.previous === undefined ? 'old@example.com' : options.previous,
    },
    ...(options.eventId === undefined ? {} : { eventId: options.eventId }),
    ...(options.created === undefined ? {} : { created: options.created }),
  });

const changesIn = (entries: readonly LedgerEntry[]) =>
  entries.filter((e): e is EmailChangeRow => e.kind === 'email_change');

describe('what a customer edit records', () => {
  it('records the old and new address when the email was edited', () => {
    const result = classify(edit({ eventId: 'evt_1', created: 7 }), 99);
    expect(result).toEqual({
      action: 'record',
      row: {
        kind: 'email_change',
        eventId: 'evt_1',
        customerId: 'cus_1',
        email: 'new@example.com',
        previousEmail: 'old@example.com',
        eventCreated: 7,
        storedAt: 99,
      },
    });
  });

  it.each([
    ['a phone edit', { phone: null }],
    ['a name edit', { name: 'Old Name' }],
    ['no old values at all', undefined],
  ])('records nothing for %s', (_name, previous) => {
    const event = customerEvent({
      customerId: 'cus_1',
      email: 'new@example.com',
      ...(previous === undefined ? {} : { previous }),
    });
    expect(classify(event, NOW_MS).action).toBe('ignore');
  });

  it('refuses an email edit whose customer cannot be read', () => {
    const event = {
      id: 'evt_bad',
      type: 'customer.updated',
      created: 1,
      data: { object: { id: 5 }, previous_attributes: { email: 'a' } },
    };
    expect(() => classify(event, NOW_MS)).toThrow(/evt_bad/);
  });

  it('stores one row however often the event arrives', async () => {
    const ledger = d1Ledger(database);
    const event = edit({ eventId: 'evt_1' });
    expect(await recordEvent(ledger, event, NOW_MS)).toBe('inserted');
    expect(await recordEvent(ledger, event, NOW_MS)).toBe('duplicate');
    expect(changesIn(await ledger.all())).toHaveLength(1);
  });

  it('asks Stripe for no more than the 20 event types it allows', () => {
    expect(HANDLED_EVENTS).toContain('customer.updated');
    expect(HANDLED_EVENTS.length).toBeLessThanOrEqual(20);
  });
});

describe('which edit counts for a customer', () => {
  const change = (
    over: Partial<EmailChangeRow> & { eventId: string },
  ): EmailChangeRow => ({
    kind: 'email_change',
    customerId: 'cus_1',
    email: 'x@example.com',
    previousEmail: null,
    eventCreated: 1,
    storedAt: 1,
    ...over,
  });
  const winner = (rows: EmailChangeRow[]) =>
    latestEmailChanges(rows).get('cus_1')?.email;

  it('takes the newest second, whatever the order of the rows', () => {
    const older = change({
      eventId: 'evt_z',
      email: 'a@example.com',
      eventCreated: 1,
    });
    const newer = change({
      eventId: 'evt_a',
      email: 'b@example.com',
      eventCreated: 2,
    });
    expect(winner([older, newer])).toBe('b@example.com');
    expect(winner([newer, older])).toBe('b@example.com');
  });

  it('in one second takes the address no other edit replaced', () => {
    const rows = [
      change({
        eventId: 'evt_z',
        email: 'b@example.com',
        previousEmail: 'a@example.com',
      }),
      change({
        eventId: 'evt_a',
        email: 'c@example.com',
        previousEmail: 'B@example.com',
      }),
    ];
    expect(winner(rows)).toBe('c@example.com');
    expect(winner([...rows].reverse())).toBe('c@example.com');
  });

  it('keeps each customer apart', () => {
    const rows = [
      change({ eventId: 'evt_1', email: 'a@example.com' }),
      change({
        eventId: 'evt_2',
        customerId: 'cus_2',
        email: 'b@example.com',
        eventCreated: 9,
      }),
    ];
    expect(winner(rows)).toBe('a@example.com');
  });
});

describe('the poll that brings edits without the webhook', () => {
  function refusingCustomerList(reader: StrictStripe) {
    const events = reader.events.bind(reader);
    reader.events = (query) =>
      query.types.includes('customer.updated')
        ? Promise.reject(new StripePermissionDenied('events.list', 'refused'))
        : events(query);
    return reader;
  }

  const world = () => {
    const made = emptyWorld();
    const has = stripeHas(made);
    has.payment({ sessionId: 'cs_1', paymentIntent: 'pi_1', created: T });
    has.refund({ refundId: 're_1', paymentIntent: 'pi_1', amount: 100 });
    has.dispute({ disputeId: 'dp_1', paymentIntent: 'pi_1' });
    made.events.push(edit({ eventId: 'evt_edit', created: T }));
    return made;
  };

  const reconcile = (
    reader: StrictStripe,
    ledger: Ledger = d1Ledger(database),
  ) =>
    runReconcile({
      reader,
      ledger,
      runLog: d1RunLog(database),
      scope: SCOPE,
      observedAt: NOW_S,
    });

  it('stores the edit and says nothing is left to heal', async () => {
    const run = await reconcile(new StrictStripe(world()));
    expect(changesIn(await d1Ledger(database).all())).toHaveLength(1);
    expect(run).toMatchObject({ complete: true, unhealed: 0 });
  });

  it('reads on past a first page of other edits', async () => {
    const made = world();
    const names = Array.from({ length: MAX_PAGE }, () =>
      customerEvent({
        customerId: 'cus_1',
        email: 'old@example.com',
        previous: { name: 'Prior' },
        created: T + 1,
      }),
    );
    made.events.push(...names);
    await reconcile(new StrictStripe(made));
    expect(changesIn(await d1Ledger(database).all())).toHaveLength(1);
  });

  it('asks for the edits on their own, after payments, refunds and disputes', async () => {
    const asked: string[][] = [];
    const reader = new StrictStripe(world());
    const events = reader.events.bind(reader);
    reader.events = (query) => {
      asked.push([...query.types]);
      return events(query);
    };
    await reconcile(reader);
    expect(reader.calls).toEqual([
      'sessions',
      'events',
      'refunds',
      'disputes',
      'events',
    ]);
    expect(asked.at(-1)).toEqual([...CUSTOMER_EVENTS]);
    expect(asked[0]).not.toContain('customer.updated');
  });

  it('still heals payments, refunds and disputes when the key may not list the edits, and says the run is incomplete', async () => {
    const reader = refusingCustomerList(new StrictStripe(world()));
    const run = await reconcile(reader);
    const rows = await d1Ledger(database).all();
    expect(rows.map((r) => r.kind).sort()).toEqual([
      'dispute',
      'payment',
      'refund',
    ]);
    expect(viewIn(rows).attendees).toMatchObject([{ state: 'disputed' }]);
    expect(run.complete).toBe(false);
    expect(run.unhealed).toBeGreaterThan(0);
  });

  it('stays inside the call budget with two links and every list past its page cap', async () => {
    const made = emptyWorld();
    const has = stripeHas(made);
    const over = BUDGET.pagesPerList * MAX_PAGE + 5;
    for (const link of ['plink_early', 'plink_standard']) {
      for (let n = 0; n < over; n += 1) {
        has.payment({
          sessionId: `cs_${link}_${String(n)}`,
          paymentLink: link,
          created: T + n,
        });
      }
    }
    for (let n = 0; n < over; n += 1) {
      has.refund({ refundId: `re_${String(n)}`, created: T + n });
      has.dispute({ disputeId: `dp_${String(n)}`, created: T + n });
      made.events.push(edit({ eventId: `evt_c_${String(n)}`, created: T + n }));
    }
    const reader = new StrictStripe(made);
    const run = await runReconcile({
      reader,
      ledger: d1Ledger(database),
      runLog: d1RunLog(database),
      scope: {
        linkIds: ['plink_early', 'plink_standard'],
        workshop: SCOPE.workshop,
      },
      observedAt: NOW_S,
      baseCalls: 2,
    });
    expect(run.stripeCalls).toBeLessThanOrEqual(BUDGET.stripeCalls);
    expect(reader.calls.length + 2).toBeLessThanOrEqual(BUDGET.stripeCalls);
    expect(run.complete).toBe(false);
  });

  it('spends no more writes than the cap, after the money rows, newest edit first', async () => {
    const made = emptyWorld();
    const has = stripeHas(made);
    has.payment({ sessionId: 'cs_1', created: T });
    for (let n = 0; n < BUDGET.inserts + 5; n += 1) {
      made.events.push(
        edit({
          eventId: `evt_c_${String(n).padStart(2, '0')}`,
          email: `n${String(n)}@example.com`,
          created: T + n,
        }),
      );
    }
    const first = await reconcile(new StrictStripe(made));
    const rows = await d1Ledger(database).all();
    expect(first.inserted).toBe(BUDGET.inserts);
    expect(rows.filter((r) => r.kind === 'payment')).toHaveLength(1);
    expect(latestEmailChanges(rows).get('cus_1')?.email).toBe(
      `n${String(BUDGET.inserts + 4)}@example.com`,
    );
    expect(first.unhealed).toBe(6);
    const second = await reconcile(new StrictStripe(made));
    expect(second).toMatchObject({ inserted: 6, unhealed: 0 });
    const third = await reconcile(new StrictStripe(made));
    expect(third).toMatchObject({ inserted: 0, unhealed: 0 });
  });
});

describe('migration 0006 on a database that already holds rows', () => {
  const MIGRATION = '0006_email_corrections.sql';

  /** The statements the Worker that is live before this change runs. */
  const OLD_SELECT =
    'SELECT event_id, object_id, object_key, event_type, kind, session_id, payment_intent, charge_id, customer_id, payment_link_id, amount, currency, status, buyer_name, buyer_email, instagram, event_created, stored_at, mode, workshop FROM payment_events ORDER BY id';
  const OLD_INTENTS =
    'SELECT session_id, kind, created_at FROM email_outbox ORDER BY id';
  const OLD_EVENTS = `SELECT session_id, kind, seq, event, at, provider_id, reason
FROM email_log ORDER BY id`;
  const OLD_APPEND = `INSERT INTO email_log
  (session_id, kind, seq, event, at, provider_id, reason)
SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
WHERE NOT EXISTS (
  SELECT 1 FROM email_log WHERE session_id = ?1 AND kind = ?2 AND seq = ?3
)`;

  const all = async (sql: string) =>
    (await database.db.prepare(sql).all()).results;
  const TABLES = [
    'payment_events',
    'reconcile_runs',
    'email_outbox',
    'email_log',
  ];
  const snapshot = async () =>
    Promise.all(TABLES.map((table) => all(`SELECT * FROM ${table}`)));

  async function apply(file: string) {
    for (const statement of statementsOf(migrationSql(file))) {
      await database.db.prepare(statement).run();
    }
  }

  async function withRowsAtMigration0005() {
    for (const table of [
      'correction_log',
      'email_changes',
      'email_log',
      'email_outbox',
      'payment_events',
      'reconcile_runs',
    ]) {
      await database.db.prepare(`DROP TABLE IF EXISTS ${table}`).run();
    }
    for (const file of migrationFiles().filter((f) => f < MIGRATION)) {
      await apply(file);
    }
    const ledger = d1Ledger(database);
    await recordEvent(ledger, bookingEvent({ sessionId: 'cs_1' }), NOW_MS);
    await recordEvent(ledger, bookingEvent({ sessionId: 'cs_2' }), NOW_MS);
    await d1RunLog(database).append({
      ranAt: NOW_S,
      complete: true,
      stripePlaces: 2,
      recordPlaces: 2,
      inserted: 0,
      unhealed: 0,
      stripeCalls: 3,
    });
    await database.db
      .prepare(OLD_APPEND)
      .bind('cs_1', 'confirmation', 1, 'claimed', 5, null, null)
      .run();
  }

  it('keeps every row, and the statements the live Worker runs still work', async () => {
    await withRowsAtMigration0005();
    const before = await snapshot();
    await apply(MIGRATION);
    expect(await snapshot()).toEqual(before);

    expect(await all(OLD_SELECT)).toHaveLength(2);
    expect(await all(OLD_INTENTS)).toHaveLength(4);
    expect(await all(OLD_EVENTS)).toHaveLength(1);
    const appended = await database.db
      .prepare(OLD_APPEND)
      .bind('cs_1', 'confirmation', 2, 'sent', 6, 'msg', null)
      .run();
    expect(appended.meta.changes).toBe(1);
    await recordEvent(
      d1Ledger(database),
      bookingEvent({ sessionId: 'cs_3' }),
      NOW_MS,
    );
    expect(await all(OLD_INTENTS)).toHaveLength(6);
    expect(await all(OLD_SELECT)).toHaveLength(3);
  });

  describe('the two new tables are insert-only', () => {
    const CHANGE =
      "INSERT INTO email_changes (event_id, customer_id, email, previous_email, event_created, stored_at) VALUES ('evt_1', 'cus_1', 'a@example.com', 'b@example.com', 1, 1)";
    const LOG =
      "INSERT INTO correction_log (session_id, address, seq, event, at) VALUES ('cs_1', 'a@example.com', 1, 'claimed', 1)";

    beforeEach(async () => {
      await database.db.prepare(CHANGE).run();
      await database.db.prepare(LOG).run();
    });

    it.each([
      ['email_changes', 'UPDATE email_changes SET email = NULL'],
      ['email_changes', 'DELETE FROM email_changes'],
      [
        'email_changes',
        "INSERT OR REPLACE INTO email_changes (event_id, customer_id, event_created, stored_at) VALUES ('evt_1', 'cus_9', 9, 9)",
      ],
      [
        'email_changes',
        "REPLACE INTO email_changes (id, event_id, customer_id, event_created, stored_at) VALUES (1, 'evt_9', 'cus_9', 9, 9)",
      ],
      ['correction_log', "UPDATE correction_log SET event = 'sent'"],
      ['correction_log', 'DELETE FROM correction_log'],
      [
        'correction_log',
        "INSERT OR REPLACE INTO correction_log (session_id, address, seq, event, at) VALUES ('cs_1', 'a@example.com', 1, 'sent', 9)",
      ],
      [
        'correction_log',
        "REPLACE INTO correction_log (id, session_id, address, seq, event, at) VALUES (1, 'cs_9', 'z@example.com', 7, 'sent', 9)",
      ],
    ])('%s refuses: %s', async (table, sql) => {
      const before = await all(`SELECT * FROM ${table}`);
      await expect(database.db.prepare(sql).run()).rejects.toThrow(
        /append-only/,
      );
      expect(await all(`SELECT * FROM ${table}`)).toEqual(before);
    });

    it('refuses a step that is not one of the five', async () => {
      await expect(
        database.db
          .prepare(
            "INSERT INTO correction_log (session_id, address, seq, event, at) VALUES ('cs_2', 'a@example.com', 1, 'delivered', 1)",
          )
          .run(),
      ).rejects.toThrow();
    });
  });
});

describe('the other rows are untouched by an edit', () => {
  it('leaves places and money as they were', async () => {
    const ledger = d1Ledger(database);
    await recordEvent(
      ledger,
      sessionEvent({ sessionId: 'cs_1', customer: 'cus_1' }),
      NOW_MS,
    );
    const before = viewIn(await ledger.all());
    await recordEvent(ledger, edit(), NOW_MS);
    const after = viewIn(await ledger.all());
    expect(after.unmatched).toEqual(before.unmatched);
    expect(after.attendees).toEqual(
      before.attendees.map((a) => ({ ...a, email: 'new@example.com' })),
    );
  });
});
