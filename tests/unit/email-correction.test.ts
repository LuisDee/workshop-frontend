import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildDoorList } from '../../src/admin/door-list';
import { doorWorkshop } from '../../src/admin/workshop';
import { drainDue } from '../../src/email/drain';
import { POLICY, type EmailLogEvent } from '../../src/email/ports';
import { buildEmailRuntime } from '../../src/email/runtime';
import { selectLedgerRows } from '../../src/record/d1-ledger';
import {
  bookingNumber,
  ledgerView,
  placesTaken,
} from '../../src/record/derive';
import { recordEvent } from '../../src/record/ingest';
import { runReconcile } from '../../src/record/reconcile';
import { createWebhookHandler } from '../../src/record/webhook';
import { readerOver, run as attendees } from './support/attendees';
import {
  NOW_MS,
  NOW_S,
  WEBHOOK_SECRET,
  blockNetwork,
  customerEvent,
  d1RunLog,
  disputeEvent,
  openDatabase,
  refundEvent,
  signedRequest,
  type TestDatabase,
} from './support/record';
import {
  ORGANISERS,
  SITE,
  WORKSHOP,
  bookingEvent,
  d1Stack,
  type Booking,
  type Stack,
} from './support/email';
import { StrictStripe, emptyWorld } from './support/stripe-reader';

const OLD = 'ana@example.com';
const RIGHT = 'ana.right@example.com';
const THIRD = 'ana.third@example.com';
const CUSTOMER = 'cus_1';

let database: TestDatabase;
let stack: Stack;

beforeAll(async () => {
  blockNetwork();
  database = await openDatabase();
}, 60_000);
afterAll(async () => {
  await database.dispose();
});
beforeEach(async () => {
  await database.reset();
  stack = d1Stack(database);
});

const record = (event: Parameters<typeof recordEvent>[1]) =>
  recordEvent(stack.ledger, event, NOW_MS);

const booking = (more: Partial<Booking> = {}) =>
  bookingEvent({
    sessionId: 'cs_1',
    customer: CUSTOMER,
    email: OLD,
    ...more,
  });

const pay = (more: Partial<Booking> = {}) => record(booking(more));

const edit = (
  previous: string | null,
  email: string | null,
  more: { created?: number; eventId?: string; customerId?: string } = {},
) =>
  customerEvent({
    customerId: more.customerId ?? CUSTOMER,
    email,
    previous: { email: previous },
    ...(more.created === undefined ? {} : { created: more.created }),
    ...(more.eventId === undefined ? {} : { eventId: more.eventId }),
  });

const drain = () => drainDue(stack.deps);
const sentTo = () => stack.sender.delivered.flatMap((m) => m.to);

const scope = () => ({ linkIds: [], workshop: WORKSHOP.stripeLookupKey });

const doorList = async () =>
  buildDoorList(await selectLedgerRows(database.db), doorWorkshop());
const doorEmails = async () => (await doorList()).bookings.map((b) => b.email);

const cli = async () =>
  attendees([], {
    reader: readerOver(database),
    workshops: [{ slug: 'w', label: WORKSHOP.stripeLookupKey }],
  });

const correctionLog = async () =>
  (
    await database.db
      .prepare(
        'SELECT session_id, address, seq, event, reason FROM correction_log ORDER BY id',
      )
      .all()
  ).results as {
    session_id: string;
    address: string;
    seq: number;
    event: string;
    reason: string | null;
  }[];

const originalLog = async (sessionId = 'cs_1') =>
  (await stack.store.events())
    .filter((e) => e.sessionId === sessionId && e.kind === 'confirmation')
    .sort((a, b) => a.seq - b.seq)
    .map((e) => [e.event, e.reason]);

/** The webhook route's wiring: payments drain one session, edits drain all. */
function app() {
  const logs: Record<string, unknown>[] = [];
  const log = (line: Record<string, unknown>) => void logs.push(line);
  const runtime = buildEmailRuntime(
    {
      DB: database.db,
      EMAIL_MODE: 'catcher',
      MAILPIT_URL: 'http://127.0.0.1:8025',
      EMAIL_FROM: 'tickets@example.com',
      APP_ENV: 'development',
    },
    {
      sender: stack.sender,
      workshop: WORKSHOP,
      site: SITE,
      now: stack.time.now,
      log,
    },
  );
  const work: Promise<unknown>[] = [];
  const handler = createWebhookHandler({
    secret: WEBHOOK_SECRET,
    ledger: stack.ledger,
    now: () => NOW_MS,
    log,
    afterStored: async ({ sessionId }) => {
      await runtime.drainSession(sessionId);
    },
    afterEmailChange: async () => {
      await runtime.drainDue();
    },
    waitUntil: (p) => void work.push(p),
  });
  return {
    runtime,
    logs,
    async deliver(event: unknown) {
      const response = await handler(await signedRequest(event));
      await Promise.all(work.splice(0));
      return response.text();
    },
  };
}

describe('must hold 1: the newest correction wins, in any arrival order', () => {
  const first = () => edit(OLD, RIGHT, { created: NOW_S - 100, eventId: 'a' });
  const second = () =>
    edit(RIGHT, THIRD, { created: NOW_S - 50, eventId: 'b' });

  it.each([
    ['oldest first', [first, second]],
    ['newest first', [second, first]],
  ])(
    'shows and sends the last address, %s',
    async (_name, order: (typeof first)[]) => {
      await pay();
      await drain();
      for (const make of order) await record(make());
      await drain();
      expect(await doorEmails()).toEqual([THIRD]);
      expect((await cli()).out).toContain(THIRD);
      expect(sentTo()).toEqual([OLD, THIRD]);
    },
  );

  it('sends each of two corrections that are drained in turn', async () => {
    await pay();
    await drain();
    await record(first());
    await drain();
    await record(second());
    await drain();
    expect(sentTo()).toEqual([OLD, RIGHT, THIRD]);
    expect(await doorEmails()).toEqual([THIRD]);
  });

  it.each([
    ['chain order', false],
    ['reverse order', true],
  ])(
    'takes the end of the chain for two edits in the same second, even against the event id (%s)',
    async (_name, reversed) => {
      const at = NOW_S - 30;
      const toRight = edit(OLD, RIGHT, { created: at, eventId: 'evt_z' });
      const toThird = edit(RIGHT, THIRD, { created: at, eventId: 'evt_a' });
      await pay();
      await drain();
      for (const event of reversed ? [toThird, toRight] : [toRight, toThird]) {
        await record(event);
      }
      await drain();
      expect(await doorEmails()).toEqual([THIRD]);
      expect(sentTo()).toEqual([OLD, THIRD]);
    },
  );

  it('falls back to the greatest event id when same-second edits go round in a circle', async () => {
    const at = NOW_S - 30;
    await pay();
    await drain();
    await record(edit(RIGHT, THIRD, { created: at, eventId: 'evt_2' }));
    await record(edit(THIRD, RIGHT, { created: at, eventId: 'evt_1' }));
    expect(await doorEmails()).toEqual([THIRD]);
  });
});

describe('must hold 2: one confirmation for each corrected address of a booking', () => {
  it('sends the same message as the first one, to the new address, with a key of its own', async () => {
    await pay();
    await drain();
    await record(edit(OLD, RIGHT));
    await drain();
    const [original, corrected] = stack.sender.delivered;
    expect(corrected?.to).toEqual([RIGHT]);
    expect(corrected?.subject).toBe(original?.subject);
    expect(corrected?.html).toBe(original?.html);
    expect(corrected?.text).toBe(original?.text);
    const hash = createHash('sha256').update(RIGHT).digest('hex').slice(0, 32);
    expect(corrected?.idempotencyKey).toBe(
      `corrected-confirmation:cs_1:${hash}`,
    );
  });

  it('sends once when the same edit is delivered again and again, and drained again', async () => {
    const web = app();
    await web.deliver(booking());
    const event = edit(OLD, RIGHT);
    expect(await web.deliver(event)).toBe('inserted');
    expect(await web.deliver(event)).toBe('duplicate');
    await drain();
    await drain();
    expect(sentTo()).toEqual([OLD, RIGHT]);
  });

  it('sends once for each booking when drains race', async () => {
    await pay();
    await pay({ sessionId: 'cs_2' });
    await drain();
    await record(edit(OLD, RIGHT));
    await Promise.all([drain(), drain(), drain()]);
    await drain();
    expect([...sentTo()].sort()).toEqual([OLD, OLD, RIGHT, RIGHT].sort());
  });

  it('lets one of many racing claims on the log take a step', async () => {
    const results = await Promise.all(
      Array.from({ length: 6 }, () =>
        stack.store.append({
          sessionId: 'cs_1',
          kind: 'corrected-confirmation',
          address: RIGHT,
          seq: 1,
          event: 'claimed',
          at: 1,
          providerId: null,
          reason: null,
        }),
      ),
    );
    expect(results.filter((r) => r === 'inserted')).toHaveLength(1);
  });

  it('sends once when the webhook and the poll bring the edit at the same moment', async () => {
    const web = app();
    await web.deliver(booking());
    const event = edit(OLD, RIGHT);
    const world = emptyWorld();
    world.events.push(event);
    await Promise.all([
      web.deliver(event),
      runReconcile({
        reader: new StrictStripe(world),
        ledger: stack.ledger,
        runLog: d1RunLog(database),
        scope: scope(),
        observedAt: NOW_S,
      }),
    ]);
    await Promise.all([drain(), drain()]);
    expect(sentTo()).toEqual([OLD, RIGHT]);
  });

  it('reaches the door list and the buyer by the poll alone, with no webhook', async () => {
    await pay();
    await drain();
    const world = emptyWorld();
    world.events.push(edit(OLD, RIGHT));
    await runReconcile({
      reader: new StrictStripe(world),
      ledger: stack.ledger,
      runLog: d1RunLog(database),
      scope: scope(),
      observedAt: NOW_S,
    });
    expect(await doorEmails()).toEqual([RIGHT]);
    await drain();
    expect(sentTo()).toEqual([OLD, RIGHT]);
  });

  it('sends to an address once even when the customer returns to it after another', async () => {
    await pay();
    await drain();
    await record(edit(OLD, RIGHT, { created: NOW_S - 90 }));
    await drain();
    await record(edit(RIGHT, THIRD, { created: NOW_S - 60 }));
    await drain();
    await record(edit(THIRD, RIGHT, { created: NOW_S - 30 }));
    await drain();
    expect(sentTo()).toEqual([OLD, RIGHT, THIRD]);
    expect(await doorEmails()).toEqual([RIGHT]);
  });

  it('retries a send the provider took but did not confirm, and the buyer gets one', async () => {
    await pay();
    await drain();
    await record(edit(OLD, RIGHT));
    stack.sender.script('accepted-then-timeout');
    await drain();
    stack.time.advance(POLICY.backoffSeconds[0]);
    await drain();
    expect(sentTo()).toEqual([OLD, RIGHT]);
    expect((await correctionLog()).map((r) => r.event)).toEqual([
      'claimed',
      'retry',
      'claimed',
      'sent',
    ]);
  });

  it('sends one copy when the address is retyped in capitals while a send is unconfirmed', async () => {
    await pay();
    await drain();
    await record(edit(OLD, 'Ana.Right@Example.com', { created: NOW_S - 60 }));
    stack.sender.script('accepted-then-timeout');
    await drain();
    await record(edit('Ana.Right@Example.com', RIGHT, { created: NOW_S - 30 }));
    stack.time.advance(POLICY.backoffSeconds[0]);
    await drain();
    expect(sentTo()).toEqual([OLD, RIGHT]);
    expect((await correctionLog()).at(-1)?.event).toBe('sent');
  });

  it('counts a failed corrected confirmation, and one still waiting, in the status counts', async () => {
    const web = app();
    await web.deliver(booking());
    await record(edit(OLD, RIGHT));
    expect(await web.runtime.counts()).toEqual({ pending: 1, failed: 0 });
    stack.sender.script({ ok: false, retryable: false, reason: 'http-403' });
    await drain();
    expect(await web.runtime.counts()).toEqual({ pending: 0, failed: 1 });
  });

  it('sends nothing more to the checkout address when a refused first try is followed by a correction', async () => {
    await pay();
    stack.sender.script({ ok: false, retryable: true, reason: 'http-429' });
    await drain();
    await record(edit(OLD, RIGHT));
    stack.time.advance(POLICY.backoffSeconds[0]);
    await drain();
    await drain();
    expect(stack.sender.calls.flatMap((m) => m.to)).toEqual([OLD, RIGHT]);
    expect(sentTo()).toEqual([RIGHT]);
    expect(await originalLog()).toEqual([
      ['claimed', null],
      ['retry', 'http-429'],
      ['claimed', null],
      ['skipped', 'email-corrected'],
    ]);
  });
});

/**
 * A correction back to the checkout address repeats the first confirmation
 * under its key, which the provider holds for 24 hours. The limit is on when
 * we send, counted from the first try that may have arrived.
 */
describe('must hold 2: the way back to the checkout address', () => {
  const HOUR = 3600;
  const refused = { ok: false, retryable: true, reason: 'http-429' } as const;
  /** The first try, a correction, and the retry that stands down. */
  const correctedAfter = async (firstTry: () => Promise<unknown>) => {
    await pay();
    await firstTry();
    await record(edit(OLD, RIGHT, { created: stack.time.now() }));
    stack.time.advance(POLICY.leaseSeconds + 1);
    await drain();
  };
  const unanswered = async () => {
    stack.sender.script('accepted-then-timeout');
    await drain();
  };
  const backToOld = (created: number) => record(edit(RIGHT, OLD, { created }));

  it.each([
    ['a send that timed out', unanswered],
    [
      'a send that was never noted',
      async () => {
        let lost = false;
        await drainDue({
          ...stack.deps,
          store: {
            ...stack.deps.store,
            append: (event: EmailLogEvent) => {
              if (!lost && event.event === 'sent') {
                lost = true;
                return Promise.reject(new Error('D1 gone'));
              }
              return stack.deps.store.append(event);
            },
          },
        });
      },
    ],
  ])(
    'gives it one copy when the poll is down a day after %s',
    async (_name, firstTry) => {
      await correctedAfter(firstTry);
      const changedBack = stack.time.now();
      stack.time.advance(25 * HOUR);
      await backToOld(changedBack);
      await drain();
      await drain();
      expect(sentTo()).toEqual([OLD, RIGHT]);
    },
  );

  it.each([
    [
      'the payment reached the record three days late',
      async () => {
        await pay({ created: NOW_S - 72 * HOUR });
        await drain();
      },
    ],
    [
      'every retry of the first send ran out',
      async () => {
        await pay();
        stack.sender.script(refused);
        await drain();
        stack.time.advance(7 * HOUR);
        await drain();
      },
    ],
  ])(
    'sends to it when the first confirmation never went because %s',
    async (_why, firstFails) => {
      await firstFails();
      await record(edit(OLD, RIGHT, { created: stack.time.now() }));
      await drain();
      stack.time.advance(60);
      await record(edit(RIGHT, OLD, { created: stack.time.now() }));
      await drain();
      await drain();
      expect(sentTo()).toEqual([RIGHT, OLD]);
    },
  );

  it('reaches it ten hours after a try that never arrived', async () => {
    await correctedAfter(async () => {
      stack.sender.script(refused);
      await drain();
    });
    stack.time.advance(10 * HOUR);
    await backToOld(stack.time.now());
    await drain();
    expect(sentTo()).toEqual([RIGHT, OLD]);
  });

  it('does not retry it at 25 hours when the send at 22 hours failed', async () => {
    await correctedAfter(unanswered);
    stack.time.advance(22 * HOUR);
    await backToOld(stack.time.now());
    stack.sender.script(refused);
    await drain();
    stack.time.advance(3 * HOUR);
    await drain();
    await drain();
    expect(sentTo()).toEqual([OLD, RIGHT]);
    expect((await correctionLog()).slice(-2).map((r) => r.reason)).toEqual([
      null,
      'key-expired',
    ]);
  });
});

describe('must hold 2 and 4: what changes while a drain is working', () => {
  /** Runs `meanwhile` once, just before the first corrected send is claimed. */
  const pausedAtClaim = (meanwhile: () => Promise<unknown>) => {
    let done = false;
    return {
      ...stack.deps,
      store: {
        ...stack.deps.store,
        append: async (event: EmailLogEvent) => {
          if (!done && event.kind === 'corrected-confirmation') {
            done = true;
            await meanwhile();
          }
          return stack.deps.store.append(event);
        },
      },
    };
  };

  it('does not send to an address a newer edit replaced, and does when it returns', async () => {
    await pay();
    await drain();
    await record(edit(OLD, RIGHT, { created: NOW_S - 90 }));
    await drainDue(
      pausedAtClaim(async () => {
        await record(edit(RIGHT, THIRD, { created: NOW_S - 60 }));
        await drain();
      }),
    );
    expect(sentTo()).toEqual([OLD, THIRD]);
    await record(edit(THIRD, RIGHT, { created: NOW_S - 30 }));
    await drain();
    expect(sentTo()).toEqual([OLD, THIRD, RIGHT]);
  });

  it('does not send a corrected confirmation for a booking refunded during the batch', async () => {
    const other = { sessionId: 'cs_2', customer: 'cus_2' };
    await pay();
    await record(booking({ ...other, email: 'bo@example.com' }));
    await drain();
    await record(edit(OLD, RIGHT));
    await record(
      edit('bo@example.com', 'bo.right@example.com', { customerId: 'cus_2' }),
    );
    const { sender } = stack.deps;
    let refunded = false;
    await drainDue({
      ...stack.deps,
      sender: {
        send: async (message) => {
          if (!refunded) {
            refunded = true;
            await record(refundEvent({ paymentIntent: 'pi_cs_2' }));
          }
          return sender.send(message);
        },
      },
    });
    expect(sentTo()).toContain(RIGHT);
    expect(sentTo()).not.toContain('bo.right@example.com');
  });

  it('never sends to the checkout address when the note that it stood down was lost', async () => {
    await record(edit(OLD, RIGHT));
    await pay();
    let lost = false;
    await drainDue({
      ...stack.deps,
      store: {
        ...stack.deps.store,
        append: (event: EmailLogEvent) => {
          if (!lost && event.event === 'skipped') {
            lost = true;
            return Promise.reject(new Error('D1 gone'));
          }
          return stack.deps.store.append(event);
        },
      },
    });
    stack.time.advance(POLICY.leaseSeconds + 1);
    await drain();
    expect(sentTo()).toEqual([RIGHT]);
    expect(await originalLog()).toEqual([
      ['claimed', null],
      ['claimed', null],
      ['skipped', 'email-corrected'],
    ]);
  });

  /** Loses the first write of this outcome, as a D1 outage would. */
  const losing = (outcome: EmailLogEvent['event']) => {
    let lost = false;
    return {
      ...stack.deps,
      store: {
        ...stack.deps.store,
        append: (event: EmailLogEvent) => {
          if (!lost && event.event === outcome) {
            lost = true;
            return Promise.reject(new Error('D1 gone'));
          }
          return stack.deps.store.append(event);
        },
      },
    };
  };
  const askedFor = (address: string) =>
    stack.sender.calls.filter((m) => m.to.includes(address)).length;
  const DAY_LATER = 25 * 60 * 60;

  it('settles for a payment that reached the record days late', async () => {
    await pay({ created: NOW_S - POLICY.maxAgeSeconds - 60 });
    expect((await drain()).skipped).toBeGreaterThan(0);
    stack.time.advance(60);
    expect((await drain()).skipped).toBe(0);
  });

  it('does not try again a day later what the provider may have taken before the address was replaced', async () => {
    await pay();
    await drain();
    await record(edit(OLD, RIGHT, { created: NOW_S - 90 }));
    stack.sender.script('accepted-then-timeout');
    await drain();
    stack.time.advance(POLICY.backoffSeconds[0]);
    await drainDue(
      pausedAtClaim(() => record(edit(RIGHT, THIRD, { created: NOW_S }))),
    );
    stack.time.advance(DAY_LATER);
    await record(edit(THIRD, RIGHT, { created: stack.time.now() }));
    await drain();
    expect(askedFor(RIGHT)).toBe(1);
  });

  it('does not send the checkout address a second copy a day after a send it never noted', async () => {
    await pay();
    await drainDue(losing('sent'));
    await record(edit(OLD, RIGHT, { created: NOW_S - 30 }));
    stack.time.advance(POLICY.leaseSeconds + 1);
    await drain();
    stack.time.advance(DAY_LATER);
    await record(edit(RIGHT, OLD, { created: stack.time.now() }));
    await drain();
    expect(askedFor(OLD)).toBe(1);
    expect(sentTo()).toEqual([OLD, RIGHT]);
  });

  it('still reaches the checkout address when the edit is undone at once', async () => {
    await record(edit(OLD, RIGHT, { created: NOW_S - 30 }));
    await pay();
    await drainDue(losing('skipped'));
    stack.time.advance(POLICY.leaseSeconds + 1);
    await drain();
    await record(edit(RIGHT, OLD, { created: stack.time.now() }));
    await drain();
    expect(sentTo()).toEqual([RIGHT, OLD]);
  });

  it('sends to an address that was once too old when it is typed in again', async () => {
    await pay();
    await drain();
    const stale = NOW_S - POLICY.maxAgeSeconds - 60;
    await record(edit(OLD, RIGHT, { created: stale }));
    await drain();
    expect(sentTo()).toEqual([OLD]);
    await record(edit(RIGHT, OLD, { created: NOW_S - 90 }));
    await record(edit(OLD, RIGHT, { created: NOW_S - 60 }));
    await drain();
    expect(sentTo()).toEqual([OLD, RIGHT]);
    await drain();
    expect(sentTo()).toEqual([OLD, RIGHT]);
  });
});

describe('must hold 3: other edits and edits back send nothing', () => {
  it('ignores a phone or name edit, and still acts on the email edit after it', async () => {
    const web = app();
    await web.deliver(booking());
    for (const previous of [{ phone: null }, { name: 'Old Name' }]) {
      expect(
        await web.deliver(
          customerEvent({ customerId: CUSTOMER, email: OLD, previous }),
        ),
      ).toBe('ignored');
    }
    await drain();
    expect(sentTo()).toEqual([OLD]);
    await web.deliver(edit(OLD, RIGHT));
    expect(sentTo()).toEqual([OLD, RIGHT]);
  });

  it('ignores a name edit for a customer whose Stripe email already differs from the record', async () => {
    const web = app();
    await web.deliver(booking());
    const nameOnly = customerEvent({
      customerId: CUSTOMER,
      email: RIGHT,
      previous: { name: 'Old Name' },
    });
    expect(await web.deliver(nameOnly)).toBe('ignored');
    await drain();
    expect(sentTo()).toEqual([OLD]);
    expect(await doorEmails()).toEqual([OLD]);
  });

  it('sends nothing when the address goes back before anything was sent to the new one', async () => {
    await pay();
    await drain();
    await record(edit(OLD, RIGHT, { created: NOW_S - 60 }));
    await record(edit(RIGHT, OLD, { created: NOW_S - 30 }));
    await drain();
    expect(sentTo()).toEqual([OLD]);
    expect(await doorEmails()).toEqual([OLD]);
  });

  it('sends nothing when the address goes back to the one already used', async () => {
    await pay();
    await drain();
    await record(edit(OLD, RIGHT, { created: NOW_S - 60 }));
    await drain();
    await record(edit(RIGHT, OLD, { created: NOW_S - 30 }));
    await drain();
    expect(sentTo()).toEqual([OLD, RIGHT]);
    // The provider is not even asked: it forgets a key after a day.
    expect(stack.sender.calls).toHaveLength(2);
    expect(await doorEmails()).toEqual([OLD]);
  });

  it('sends nothing for a change of letter case only', async () => {
    await pay();
    await drain();
    await record(edit(OLD, 'Ana@Example.com', { created: NOW_S - 60 }));
    await drain();
    expect(sentTo()).toEqual([OLD]);
    expect(await doorEmails()).toEqual(['Ana@Example.com']);
  });

  it('does send it when the first confirmation stood down and never reached that address', async () => {
    await pay();
    await record(edit(OLD, RIGHT, { created: NOW_S - 60 }));
    await drain();
    expect(await originalLog()).toEqual([
      ['claimed', null],
      ['skipped', 'email-corrected'],
    ]);
    expect(sentTo()).toEqual([RIGHT]);
    await record(edit(RIGHT, OLD, { created: NOW_S - 30 }));
    await drain();
    await drain();
    expect(sentTo()).toEqual([RIGHT, OLD]);
  });
});

describe('must hold 4: who gets no corrected confirmation', () => {
  it.each([
    ['refunded', () => refundEvent({ paymentIntent: 'pi_cs_1' })],
    ['disputed', () => disputeEvent({ paymentIntent: 'pi_cs_1' })],
  ])('skips a %s booking', async (reason, money) => {
    await pay();
    await drain();
    await record(money());
    await record(edit(OLD, RIGHT));
    await drain();
    expect(sentTo()).toEqual([OLD]);
    expect((await correctionLog()).at(-1)).toMatchObject({
      event: 'skipped',
      reason,
    });
  });

  it.each([
    [
      'a dispute is won',
      () => disputeEvent({ paymentIntent: 'pi_cs_1', disputeId: 'dp_1' }),
      () =>
        disputeEvent({
          paymentIntent: 'pi_cs_1',
          disputeId: 'dp_1',
          type: 'charge.dispute.closed',
          status: 'won',
          created: NOW_S,
        }),
    ],
    [
      'a refund fails',
      () =>
        refundEvent({
          paymentIntent: 'pi_cs_1',
          refundId: 're_1',
          status: 'pending',
        }),
      () =>
        refundEvent({
          paymentIntent: 'pi_cs_1',
          refundId: 're_1',
          type: 'refund.failed',
          status: 'failed',
          created: NOW_S,
        }),
    ],
  ])(
    'sends to an address that is typed in again after %s',
    async (_when, open, settle) => {
      const editNow = async (from: string, to: string) => {
        stack.time.advance(30);
        await record(edit(from, to, { created: stack.time.now() }));
        await drain();
      };
      await pay();
      await drain();
      await record(open());
      await editNow(OLD, RIGHT);
      expect(sentTo()).toEqual([OLD]);
      await record(settle());
      await editNow(RIGHT, THIRD);
      // Settling alone sends nothing to the skipped address.
      expect(sentTo()).toEqual([OLD, THIRD]);
      await editNow(THIRD, RIGHT);
      await drain();
      expect(sentTo()).toEqual([OLD, THIRD, RIGHT]);
    },
  );

  it('still sends for a booking refunded only in part', async () => {
    await pay();
    await drain();
    await record(refundEvent({ paymentIntent: 'pi_cs_1', amount: 100 }));
    await record(edit(OLD, RIGHT));
    await drain();
    expect(sentTo()).toEqual([OLD, RIGHT]);
  });

  it('skips a payment for another product', async () => {
    await pay({ workshop: 'a-private-lesson' });
    await record(edit(OLD, RIGHT));
    await drain();
    expect(sentTo()).toEqual([]);
    expect((await correctionLog()).at(-1)).toMatchObject({
      event: 'skipped',
      reason: 'other-product',
    });
  });

  it('does nothing for a customer with no payment', async () => {
    await pay();
    await drain();
    await record(edit(OLD, RIGHT, { customerId: 'cus_unknown' }));
    await drain();
    expect(sentTo()).toEqual([OLD]);
    expect(await correctionLog()).toEqual([]);
    expect(await doorEmails()).toEqual([OLD]);
  });

  it('does nothing for a failed payment, and shows the new address in the command', async () => {
    await pay({ type: 'checkout.session.async_payment_failed' });
    await record(edit(OLD, RIGHT));
    await drain();
    expect(sentTo()).toEqual([]);
    expect((await cli()).out).toContain(RIGHT);
  });

  it('treats a test booking as the first confirmation does: it gets the corrected one, holding no place', async () => {
    await pay({ amount: 0 });
    await drain();
    await record(edit(OLD, RIGHT));
    await drain();
    expect(sentTo()).toEqual([OLD, RIGHT]);
    expect(stack.sender.delivered[1]?.text).toContain('Test booking');
    expect((await doorList()).taken).toBe(0);
    expect((await cli()).out).toContain(RIGHT);
  });

  it('measures the 48 hours from the edit, not from the payment', async () => {
    await pay({ created: NOW_S - 10 * 24 * 3600 });
    await record(edit(OLD, RIGHT, { created: NOW_S - 3600 }));
    await drain();
    expect(sentTo()).toEqual([RIGHT]);
  });

  it('skips an edit that is itself more than 48 hours old', async () => {
    await pay({ created: NOW_S - 10 * 24 * 3600 });
    await record(edit(OLD, RIGHT, { created: NOW_S - 3 * 24 * 3600 }));
    await drain();
    expect(sentTo()).toEqual([]);
    expect((await correctionLog()).at(-1)).toMatchObject({
      reason: 'too-old',
    });
  });
});

describe('must hold 5: a correction that arrives before its payment', () => {
  it('takes effect: one email, to the corrected address', async () => {
    const web = app();
    // The poll stored the edit 15 seconds before the payment arrived.
    await recordEvent(stack.ledger, edit(OLD, RIGHT), NOW_MS - 15_000);
    await web.deliver(booking());
    await drain();
    expect(sentTo()).toEqual([RIGHT]);
    expect(await doorEmails()).toEqual([RIGHT]);
  });
});

describe('must hold 6: an address that cannot be sent to', () => {
  it('is skipped with a reason and another booking still gets its email', async () => {
    await pay();
    await drain();
    await record(edit(OLD, 'not an address'));
    await record(
      bookingEvent({
        sessionId: 'cs_2',
        customer: 'cus_2',
        email: 'bo@example.com',
      }),
    );
    await drain();
    expect(sentTo()).toEqual([OLD, 'bo@example.com']);
    expect((await correctionLog()).at(-1)).toMatchObject({
      event: 'skipped',
      reason: 'invalid-address',
    });
  });

  it('is skipped as no address when the email is cleared, and shown as not given', async () => {
    await pay();
    await drain();
    await record(edit(OLD, null));
    await drain();
    expect(sentTo()).toEqual([OLD]);
    expect((await correctionLog()).at(-1)).toMatchObject({
      address: '',
      event: 'skipped',
      reason: 'no-address',
    });
    expect(await doorEmails()).toEqual([null]);
    // Cleared before anything went out: the checkout address gets nothing.
    await pay({
      sessionId: 'cs_2',
      customer: 'cus_2',
      email: 'bo@example.com',
    });
    await record(edit('bo@example.com', null, { customerId: 'cus_2' }));
    await drain();
    expect(sentTo()).toEqual([OLD]);
    expect(await doorEmails()).toEqual([null, null]);
  });
});

describe('must hold 7: places, money, booking numbers and notices do not change', () => {
  const withoutEmail = <T extends { email: string | null }>(booked: T) => ({
    ...booked,
    email: 'left out',
  });

  const view = async () =>
    ledgerView(await stack.ledger.all(), scope()).attendees.map(withoutEmail);

  it('keeps everything but the address, and sends no organiser notice again', async () => {
    stack = d1Stack(database, ORGANISERS);
    await pay();
    await record(
      bookingEvent({
        sessionId: 'cs_2',
        customer: 'cus_2',
        email: 'bo@example.com',
      }),
    );
    await drain();
    const before = {
      view: await view(),
      places: placesTaken(ledgerView(await stack.ledger.all(), scope())),
      number: bookingNumber(await stack.ledger.all(), scope(), 'cs_2'),
      list: (await doorList()).bookings.map(withoutEmail),
    };
    const notices = () =>
      stack.sender.calls.filter((c) =>
        c.idempotencyKey.startsWith('organiser-notice:'),
      ).length;
    expect(notices()).toBe(2);
    await record(edit(OLD, RIGHT));
    await drain();
    await drain();
    expect(await doorEmails()).toContain(RIGHT);
    expect(sentTo()).toContain(RIGHT);
    expect(await view()).toEqual(before.view);
    expect(placesTaken(ledgerView(await stack.ledger.all(), scope()))).toBe(
      before.places,
    );
    expect(bookingNumber(await stack.ledger.all(), scope(), 'cs_2')).toBe(
      before.number,
    );
    expect((await doorList()).bookings.map(withoutEmail)).toEqual(before.list);
    expect(notices()).toBe(2);
  });

  it('still sends the organiser notice when the first confirmation stands down', async () => {
    stack = d1Stack(database, ORGANISERS);
    await pay();
    await record(edit(OLD, RIGHT));
    await drain();
    expect((await originalLog()).at(-1)).toEqual([
      'skipped',
      'email-corrected',
    ]);
    expect(
      stack.sender.delivered.filter((m) =>
        m.idempotencyKey.startsWith('organiser-notice:'),
      ),
    ).toHaveLength(1);
  });
});

describe('must hold 8: the door list and npm run attendees show one address', () => {
  it('both show the corrected address and neither shows the old one', async () => {
    await pay();
    await record(edit(OLD, RIGHT));
    const command = await cli();
    expect(command.code).toBe(0);
    expect(command.out).toContain(RIGHT);
    expect(command.out).not.toContain(`${OLD} `);
    expect(await doorEmails()).toEqual([RIGHT]);
  });

  it('logs no address while sending a correction', async () => {
    const web = app();
    await web.deliver(booking());
    await web.deliver(edit(OLD, RIGHT));
    await drain();
    expect(JSON.stringify([web.logs, stack.logs])).not.toContain('example.com');
  });
});

describe('must hold 9: a confirmation already sent by hand', () => {
  /** The exact statement an operator runs, before editing the customer in Stripe. */
  const MARKER =
    "INSERT INTO correction_log (session_id, address, seq, event, at, reason) VALUES ('<session id>', lower('<address>'), 1, 'skipped', unixepoch(), 'sent-by-hand')";

  /** The check run after it: the session and the address must both be right. */
  const READ_BACK =
    "SELECT count(DISTINCT c.session_id) AS marked, count(DISTINCT CASE WHEN c.address = lower('<address>') THEN c.session_id END) AS same_address FROM correction_log c JOIN payment_events p ON p.session_id = c.session_id AND p.kind = 'payment' WHERE c.reason = 'sent-by-hand'";

  const mark = (session: string, address: string) =>
    database.db
      .prepare(
        MARKER.replace('<session id>', session).replace('<address>', address),
      )
      .run();
  const readBack = async (address: string) =>
    (await database.db.prepare(READ_BACK.replace('<address>', address)).all())
      .results;

  it('reads the mark back only when it names a paid session and the address meant', async () => {
    await pay();
    await pay({
      sessionId: 'cs_failed',
      type: 'checkout.session.async_payment_failed',
    });
    await mark('cs_mistyped', RIGHT);
    await mark('cs_failed', RIGHT);
    expect(await readBack(RIGHT)).toEqual([{ marked: 0, same_address: 0 }]);
    await mark('cs_1', THIRD);
    expect(await readBack(RIGHT)).toEqual([{ marked: 1, same_address: 0 }]);
    await mark('cs_1', RIGHT);
    expect(await readBack('Ana.Right@Example.com')).toEqual([
      { marked: 1, same_address: 1 },
    ]);
  });

  it('lets a later edit update the door list and send nothing', async () => {
    await pay();
    await drain();
    await database.db
      .prepare(
        MARKER.replace('<session id>', 'cs_1').replace(
          '<address>',
          'Ana.Right@Example.com',
        ),
      )
      .run();
    await record(edit(OLD, 'Ana.Right@example.com'));
    await drain();
    await drain();
    expect(sentTo()).toEqual([OLD]);
    expect(await doorEmails()).toEqual(['Ana.Right@example.com']);
    expect(await correctionLog()).toHaveLength(1);
    expect(await app().runtime.counts()).toEqual({ pending: 0, failed: 0 });
  });
});
