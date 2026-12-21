import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildEmailRuntime, type EmailEnv } from '../../src/email/runtime';
import { waitUntilFrom } from '../../src/email/wait-until';
import { RECONCILE_CRON } from '../../src/record/cron';
import { createWebhookHandler } from '../../src/record/webhook';
import {
  runScheduled,
  type ScheduledJobs,
  type WorkerEnv,
} from '../../src/scheduled';
import { fakeKey } from './fake-keys';
import {
  NOW_MS,
  NOW_S,
  WEBHOOK_SECRET,
  blockNetwork,
  chargeRefundedEvent,
  d1Ledger,
  disputeEvent,
  harness,
  openDatabase,
  refundEvent,
  sessionEvent,
  signedRequest,
  type TestDatabase,
} from './support/record';
import { SITE, WORKSHOP, fakeSender } from './support/email';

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

const KEY = WORKSHOP.stripeLookupKey;
const paid = (options: Parameters<typeof sessionEvent>[0] = {}) =>
  sessionEvent({ workshop: KEY, email: 'ana@example.com', ...options });

interface Hooks {
  afterStored?: (event: { sessionId: string }) => void | Promise<void>;
  waitUntil?: (work: Promise<unknown>) => void;
}

function webhook(hooks: Hooks = {}) {
  const logs: Record<string, unknown>[] = [];
  const handler = createWebhookHandler({
    secret: WEBHOOK_SECRET,
    ledger: d1Ledger(database),
    now: () => NOW_MS,
    log: (line) => logs.push(line),
    ...hooks,
  });
  return {
    logs,
    deliver: async (event: unknown) => handler(await signedRequest(event)),
  };
}

const answer = async (response: Response) => ({
  status: response.status,
  body: await response.text(),
});

describe('the webhook hook', () => {
  it('is called once with the session id when a payment is stored', async () => {
    const calls: string[] = [];
    const h = webhook({
      afterStored: ({ sessionId }) => void calls.push(sessionId),
    });
    expect((await h.deliver(paid({ sessionId: 'cs_1' }))).status).toBe(200);
    expect(calls).toEqual(['cs_1']);
  });

  it('is called again for a repeated delivery, so a crash after the row is repaired', async () => {
    const calls: string[] = [];
    const h = webhook({
      afterStored: ({ sessionId }) => void calls.push(sessionId),
    });
    const event = paid({ sessionId: 'cs_1' });
    await h.deliver(event);
    const again = await h.deliver(event);
    expect(await again.text()).toBe('duplicate');
    expect(calls).toEqual(['cs_1', 'cs_1']);
  });

  it('is called for the async payment that succeeds, and not for the unpaid session before it', async () => {
    const calls: string[] = [];
    const h = webhook({
      afterStored: ({ sessionId }) => void calls.push(sessionId),
    });
    await h.deliver(paid({ sessionId: 'cs_1', paymentStatus: 'unpaid' }));
    expect(calls).toEqual([]);
    await h.deliver(
      paid({
        sessionId: 'cs_1',
        type: 'checkout.session.async_payment_succeeded',
      }),
    );
    expect(calls).toEqual(['cs_1']);
  });

  it('is not called for a refund, a dispute, a failed payment, an unhandled event, a bad signature or a ledger failure', async () => {
    const calls: string[] = [];
    const hooks = {
      afterStored: ({ sessionId }: { sessionId: string }) => {
        calls.push(sessionId);
      },
    };
    const h = webhook(hooks);
    await h.deliver(paid({ sessionId: 'cs_1', paymentIntent: 'pi_1' }));
    calls.length = 0;
    for (const event of [
      refundEvent({ paymentIntent: 'pi_1' }),
      chargeRefundedEvent({ paymentIntent: 'pi_1' }),
      disputeEvent({ paymentIntent: 'pi_1' }),
      paid({
        sessionId: 'cs_2',
        type: 'checkout.session.async_payment_failed',
        paymentStatus: 'unpaid',
      }),
      {
        id: 'evt_x',
        type: 'customer.created',
        created: NOW_S,
        data: { object: {} },
      },
    ]) {
      expect((await h.deliver(event)).status).toBe(200);
    }
    const bad = await createWebhookHandler({
      secret: WEBHOOK_SECRET,
      ledger: d1Ledger(database),
      now: () => NOW_MS,
      log: () => undefined,
      ...hooks,
    })(
      await signedRequest(paid(), {
        secret: fakeKey('whsec_', 'wrongSecretUnitTest9999'),
      }),
    );
    expect(bad.status).toBe(400);
    const broken = createWebhookHandler({
      secret: WEBHOOK_SECRET,
      ledger: {
        append: () => Promise.reject(new Error('D1 is down')),
        all: () => Promise.resolve([]),
      },
      now: () => NOW_MS,
      log: () => undefined,
      ...hooks,
    });
    expect((await broken(await signedRequest(paid()))).status).toBe(500);
    expect(calls).toEqual([]);
  });

  it('answers exactly as it does with no hook, whatever the event', async () => {
    const events = [
      paid({ sessionId: 'cs_1', paymentIntent: 'pi_1' }),
      paid({ sessionId: 'cs_1', eventId: 'evt_twin', paymentIntent: 'pi_1' }),
      paid({ sessionId: 'cs_2', paymentStatus: 'unpaid' }),
      refundEvent({ paymentIntent: 'pi_1' }),
    ];
    const seen: Record<string, unknown>[] = [];
    const withHook = webhook({
      afterStored: () => void seen.push({}),
      waitUntil: () => undefined,
    });
    const first = [];
    for (const event of events)
      first.push(await answer(await withHook.deliver(event)));
    await database.reset();
    const bare = webhook();
    const second = [];
    for (const event of events)
      second.push(await answer(await bare.deliver(event)));
    expect(first).toEqual(second);
    expect(withHook.logs).toEqual(bare.logs);
  });

  it('answers 200 and logs the session, not the address, when the hook throws', async () => {
    for (const hook of [
      () => {
        throw new Error('boom for ana@example.com');
      },
      () => Promise.reject(new Error('boom for ana@example.com')),
    ]) {
      await database.reset();
      const work: Promise<unknown>[] = [];
      const h = webhook({
        afterStored: hook,
        waitUntil: (p) => void work.push(p),
      });
      const response = await h.deliver(paid({ sessionId: 'cs_1' }));
      expect(response.status).toBe(200);
      expect(await response.text()).toBe('inserted');
      await Promise.all(work);
      expect(work).toHaveLength(1);
      expect(h.logs.at(-1)).toMatchObject({
        outcome: 'after-stored-failed',
        sessionId: 'cs_1',
      });
      expect(JSON.stringify(h.logs)).not.toContain('ana@');
    }
  });

  it('answers 200 at once when the hook never resolves, and hands the work to waitUntil', async () => {
    const work: Promise<unknown>[] = [];
    const h = webhook({
      afterStored: () => new Promise<void>(() => undefined),
      waitUntil: (p) => void work.push(p),
    });
    const response = await h.deliver(paid({ sessionId: 'cs_1' }));
    expect(response.status).toBe(200);
    expect(work).toHaveLength(1);
  });

  it('answers 200 when waitUntil itself throws', async () => {
    const h = webhook({
      afterStored: () => undefined,
      waitUntil: () => {
        throw new Error('no execution context');
      },
    });
    const response = await h.deliver(paid({ sessionId: 'cs_1' }));
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('inserted');
    expect(h.logs.at(-1)).toMatchObject({
      outcome: 'wait-until-failed',
      sessionId: 'cs_1',
    });
  });

  it('works with a hook and no waitUntil', async () => {
    const calls: string[] = [];
    const h = webhook({
      afterStored: ({ sessionId }) => void calls.push(sessionId),
    });
    expect((await h.deliver(paid({ sessionId: 'cs_1' }))).status).toBe(200);
    expect(calls).toEqual(['cs_1']);
  });
});

describe('the execution context from Astro locals', () => {
  it('hands the work to the context, with the context as this', () => {
    const seen: { self: unknown; work: unknown }[] = [];
    const cfContext = {
      waitUntil(this: unknown, work: Promise<unknown>) {
        seen.push({ self: this, work });
      },
    };
    const hook = waitUntilFrom({ cfContext });
    const work = Promise.resolve(1);
    hook?.(work);
    expect(seen).toEqual([{ self: cfContext, work }]);
  });

  it.each([
    ['no locals', undefined],
    ['null', null],
    ['locals with no context', {}],
    ['a context that is not an object', { cfContext: 'x' }],
    ['a context with no waitUntil', { cfContext: {} }],
    ['a waitUntil that is not a function', { cfContext: { waitUntil: 1 } }],
  ])('answers undefined for %s', (_name, locals) => {
    expect(waitUntilFrom(locals)).toBeUndefined();
  });
});

describe('the email runtime', () => {
  const base = (changes: Partial<EmailEnv> = {}): EmailEnv => ({
    DB: database.db,
    EMAIL_MODE: 'catcher',
    MAILPIT_URL: 'http://127.0.0.1:8025',
    EMAIL_FROM: 'tickets@example.com',
    APP_ENV: 'development',
    ...changes,
  });

  const wire = (env: EmailEnv, sender = fakeSender()) => {
    const logs: Record<string, unknown>[] = [];
    const runtime = buildEmailRuntime(env, {
      sender,
      workshop: WORKSHOP,
      site: SITE,
      now: () => NOW_S,
      log: (line) => logs.push(line),
    });
    const work: Promise<unknown>[] = [];
    const h = webhook({
      afterStored: async ({ sessionId }) => {
        await runtime.drainSession(sessionId);
      },
      waitUntil: (p) => void work.push(p),
    });
    return { runtime, sender, logs, h, settle: () => Promise.all(work) };
  };

  it('does nothing and touches no database when email is off', async () => {
    const touched: string[] = [];
    const trap = new Proxy(
      {},
      {
        get(_target, name) {
          touched.push(String(name));
          throw new Error('the database was touched');
        },
      },
    ) as EmailEnv['DB'];
    const logs: Record<string, unknown>[] = [];
    for (const mode of [undefined, '', 'off']) {
      const runtime = buildEmailRuntime(
        { DB: trap, ...(mode === undefined ? {} : { EMAIL_MODE: mode }) },
        { log: (line) => logs.push(line) },
      );
      expect(runtime.mode).toBe('off');
      expect(await runtime.drainSession('cs_1')).toBeUndefined();
      expect(await runtime.drainDue()).toBeUndefined();
      expect(await runtime.counts()).toBeNull();
    }
    expect(touched).toEqual([]);
    expect(logs).toEqual([]);
  });

  it('sends one email for a paid booking through the webhook, and none for a repeat or a twin', async () => {
    const { h, sender, settle, runtime } = wire(base());
    expect(runtime.mode).toBe('catcher');
    const event = paid({ sessionId: 'cs_1', paymentIntent: 'pi_1' });
    await h.deliver(event);
    await settle();
    expect(sender.delivered).toHaveLength(1);
    expect(sender.delivered[0]).toMatchObject({ to: ['ana@example.com'] });
    await h.deliver(event);
    await h.deliver(
      paid({ sessionId: 'cs_1', eventId: 'evt_twin', paymentIntent: 'pi_1' }),
    );
    await settle();
    expect(sender.delivered).toHaveLength(1);
    expect(await runtime.counts()).toEqual({ pending: 0, failed: 0 });
  });

  it('sends nothing for a refund and counts nothing for it', async () => {
    const { h, sender, settle, runtime } = wire(base());
    await h.deliver(paid({ sessionId: 'cs_1', paymentIntent: 'pi_1' }));
    await settle();
    await h.deliver(refundEvent({ paymentIntent: 'pi_1' }));
    await settle();
    expect(sender.delivered).toHaveLength(1);
    expect(await runtime.counts()).toEqual({ pending: 0, failed: 0 });
  });

  it('counts a failing email as pending, and the cron drain sends it later', async () => {
    const { h, sender, settle, runtime } = wire(base());
    sender.script({ ok: false, retryable: true, reason: 'http-503' });
    await h.deliver(paid({ sessionId: 'cs_1' }));
    await settle();
    expect(sender.delivered).toHaveLength(0);
    expect(await runtime.counts()).toEqual({ pending: 1, failed: 0 });
    const later = buildEmailRuntime(base(), {
      sender,
      workshop: WORKSHOP,
      site: SITE,
      now: () => NOW_S + 3600,
      log: () => undefined,
    });
    await later.drainDue();
    expect(sender.delivered).toHaveLength(1);
    expect(await later.counts()).toEqual({ pending: 0, failed: 0 });
  });

  it('refuses a bad configuration loudly, sends nothing, and still reports what waits', async () => {
    const key = fakeKey('re_', 'UnitTestOnly_key-0123456789');
    const { h, sender, settle, runtime, logs } = wire(
      base({
        EMAIL_MODE: 'resend',
        RESEND_API_KEY: `${key} oops`,
        EMAIL_FROM: undefined,
      }),
    );
    expect(runtime.mode).toBe('refused');
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ event: 'email-config-invalid' });
    expect(JSON.stringify(logs)).not.toContain('UnitTestOnly');
    expect(await runtime.drainSession('cs_1')).toBeUndefined();
    expect(await runtime.drainDue()).toBeUndefined();
    await h.deliver(paid({ sessionId: 'cs_1' }));
    await settle();
    expect(sender.calls).toHaveLength(0);
    expect(await runtime.counts()).toEqual({ pending: 2, failed: 0 });
  });

  it('sends the confirmation to the buyer and the notice to the organisers, and logs no address', async () => {
    const { h, sender, settle, logs } = wire(
      base({ ORGANISER_EMAILS: 'steph@example.com, deja@example.com' }),
    );
    await h.deliver(paid({ sessionId: 'cs_1' }));
    await settle();
    expect(sender.delivered.map((m) => [m.idempotencyKey, m.to])).toEqual([
      ['confirmation:cs_1', ['ana@example.com']],
      ['organiser-notice:cs_1', ['steph@example.com', 'deja@example.com']],
    ]);
    expect(JSON.stringify(logs)).not.toMatch(/steph|deja|example\.com/);
  });

  it('keeps sending confirmations when the organiser list has a bad entry, and logs the entry number only', async () => {
    const { h, sender, settle, runtime, logs } = wire(
      base({ ORGANISER_EMAILS: 'steph@example.com, nobody-at-all' }),
    );
    expect(runtime.mode).toBe('catcher');
    await h.deliver(paid({ sessionId: 'cs_1' }));
    await settle();
    expect(sender.delivered.map((m) => m.idempotencyKey)).toEqual([
      'confirmation:cs_1',
    ]);
    expect(logs[0]).toMatchObject({ event: 'email-config-invalid' });
    expect(JSON.stringify(logs)).toContain('entry 2');
    expect(JSON.stringify(logs)).not.toMatch(/steph|nobody/);
    expect(await runtime.counts()).toEqual({ pending: 0, failed: 0 });
  });

  it('sends nothing at all, not even a notice, when email is off', async () => {
    const touched: string[] = [];
    const trap = new Proxy(
      {},
      {
        get(_target, name) {
          touched.push(String(name));
          throw new Error('the database was touched');
        },
      },
    ) as EmailEnv['DB'];
    const runtime = buildEmailRuntime({
      DB: trap,
      EMAIL_MODE: 'off',
      ORGANISER_EMAILS: 'steph@example.com',
    });
    expect(runtime.mode).toBe('off');
    expect(await runtime.drainDue()).toBeUndefined();
    expect(touched).toEqual([]);
  });

  it('refuses a catcher in production', () => {
    const logs: Record<string, unknown>[] = [];
    const runtime = buildEmailRuntime(base({ APP_ENV: 'production' }), {
      log: (line) => logs.push(line),
    });
    expect(runtime.mode).toBe('refused');
    expect(JSON.stringify(logs)).toContain('production');
  });

  it('the harness from the record tests still answers the same with no email', async () => {
    const h = harness(d1Ledger(database));
    expect((await h.deliver(paid())).status).toBe(200);
  });
});

describe('the every-minute cron', () => {
  const env = { RECONCILE_CRON } as WorkerEnv;
  const MINUTE = { cron: '* * * * *', scheduledTime: NOW_MS };

  function jobs(overrides: Partial<ScheduledJobs> = {}) {
    const ran: string[] = [];
    const all: ScheduledJobs = {
      reconcile: () => Promise.resolve(void ran.push('reconcile')),
      cutoff: () => Promise.resolve(void ran.push('cutoff')),
      email: () => Promise.resolve(void ran.push('email')),
      ...overrides,
    };
    return { ran, all };
  }

  it('runs the cutoff sync and the email drain, and not the reconciliation', async () => {
    const { ran, all } = jobs();
    await runScheduled(MINUTE, env, all);
    expect(ran.sort()).toEqual(['cutoff', 'email']);
  });

  it('runs only the reconciliation for its own cron', async () => {
    const { ran, all } = jobs();
    await runScheduled(
      { cron: RECONCILE_CRON, scheduledTime: NOW_MS },
      env,
      all,
    );
    expect(ran).toEqual(['reconcile']);
  });

  it('still drains the emails when the cutoff sync fails, then fails the run', async () => {
    const { ran, all } = jobs({
      cutoff: () => Promise.reject(new Error('cutoff down')),
    });
    await expect(runScheduled(MINUTE, env, all)).rejects.toThrow('cutoff down');
    expect(ran).toEqual(['email']);
  });

  it('still runs the cutoff sync when the email drain fails, then fails the run', async () => {
    const { ran, all } = jobs({
      email: () => Promise.reject(new Error('mail down')),
    });
    await expect(runScheduled(MINUTE, env, all)).rejects.toThrow('mail down');
    expect(ran).toEqual(['cutoff']);
  });

  it('fails with both errors when both fail, and a job that throws before its first await counts', async () => {
    const { all } = jobs({
      cutoff: () => {
        throw new Error('cutoff threw');
      },
      email: () => Promise.reject(new Error('mail down')),
    });
    const error = await runScheduled(MINUTE, env, all).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AggregateError);
    expect((error as AggregateError).errors.map(String)).toEqual([
      'Error: cutoff threw',
      'Error: mail down',
    ]);
  });
});

describe('a firing the Worker cannot tell apart', () => {
  function counted() {
    const ran: string[] = [];
    const jobs: ScheduledJobs = {
      reconcile: () => Promise.resolve(void ran.push('reconcile')),
      cutoff: () => Promise.resolve(void ran.push('cutoff')),
      email: () => Promise.resolve(void ran.push('email')),
    };
    return { ran, jobs };
  }

  it.each([
    ['unset', undefined],
    ['empty', ''],
  ])(
    'fails the run when RECONCILE_CRON is %s, for either cron, and runs no job',
    async (_name, value) => {
      const env = { RECONCILE_CRON: value } as unknown as WorkerEnv;
      for (const cron of ['* * * * *', RECONCILE_CRON]) {
        const { ran, jobs } = counted();
        await expect(
          runScheduled({ cron, scheduledTime: NOW_MS }, env, jobs),
        ).rejects.toThrow(/RECONCILE_CRON/);
        expect(ran).toEqual([]);
      }
    },
  );

  it('fails the run for a cron that is neither job, names it, and runs no job', async () => {
    const { ran, jobs } = counted();
    await expect(
      runScheduled(
        { cron: '5 4 * * *', scheduledTime: NOW_MS },
        { RECONCILE_CRON } as WorkerEnv,
        jobs,
      ),
    ).rejects.toThrow('5 4 * * *');
    expect(ran).toEqual([]);
  });
});
