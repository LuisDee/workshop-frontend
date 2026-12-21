import { fakeKey } from './fake-keys';
import { describe, expect, it, vi } from 'vitest';
import { main } from '../../scripts/lib/sandbox-run/cli.mjs';
import { row } from '../../scripts/lib/sandbox-run/output.mjs';
import { PLAN } from '../../scripts/lib/sandbox-run/plan.mjs';
import {
  Refused,
  readAccountId,
} from '../../scripts/lib/sandbox-run/safety.mjs';
import { SANDBOX_ACCOUNT_ID } from '../../src/env/guard';

const SANDBOX =
  'https://sandbox-workshop-frontend.luisdeburnaybastos.workers.dev';
const KEY = fakeKey('sk_test_', '51AbCdEfGhIjKlMnOp');

function harness(
  account: () => Promise<{ actual: string; pinned: string }>,
  env: Record<string, string | undefined> = { STRIPE_SECRET_KEY: KEY },
  argv = ['--site', SANDBOX, '--out', '/tmp/o'],
) {
  const err: string[] = [];
  const written = new Map<string, string>();
  const run = vi.fn(() =>
    Promise.resolve({
      rows: [row('home', true, 'ok')],
      redact: (t: string) => t,
    }),
  );
  const done = main({
    argv,
    env,
    sandboxUrl: SANDBOX,
    plan: PLAN,
    out: () => undefined,
    err: (t) => err.push(t),
    write: (f, t) => written.set(f, t),
    now: () => new Date('2027-01-01T00:00:00Z'),
    account: vi.fn(account),
    run,
  });
  return { done, err, written, run };
}

describe('the Stripe account is checked before the run', () => {
  it('refuses a key from another account: no run, no write', async () => {
    const h = harness(() =>
      Promise.resolve({ actual: 'acct_other', pinned: SANDBOX_ACCOUNT_ID }),
    );
    expect(await h.done).toBe(2);
    expect(h.run).not.toHaveBeenCalled();
    expect(h.written.size).toBe(0);
    expect(h.err.join('\n')).toContain('acct_other');
    expect(h.err.join('\n')).toContain(SANDBOX_ACCOUNT_ID);
  });

  it('refuses when the key cannot read the account, and says which permission', async () => {
    const h = harness(() =>
      Promise.reject(
        new Refused('give the restricted key the Account read permission'),
      ),
    );
    expect(await h.done).toBe(2);
    expect(h.run).not.toHaveBeenCalled();
    expect(h.written.size).toBe(0);
    expect(h.err.join('\n')).toMatch(/Account read permission/);
  });

  it('lets the run start when the key belongs to the sandbox account', async () => {
    const h = harness(() =>
      Promise.resolve({
        actual: SANDBOX_ACCOUNT_ID,
        pinned: SANDBOX_ACCOUNT_ID,
      }),
    );
    expect(await h.done).toBe(0);
    expect(h.run).toHaveBeenCalledTimes(1);
  });

  it('does not read the account on --dry', async () => {
    const account = vi.fn(() => Promise.resolve({ actual: 'x', pinned: 'y' }));
    const h = harness(account, { STRIPE_SECRET_KEY: KEY }, [
      '--dry',
      '--site',
      SANDBOX,
    ]);
    expect(await h.done).toBe(0);
    expect(account).not.toHaveBeenCalled();
  });
});

describe('APP_ENV=production', () => {
  it.each([
    [['--site', SANDBOX, '--out', '/tmp/o']],
    [['--dry', '--site', SANDBOX]],
  ])('is refused before anything is read or run (%j)', async (argv) => {
    const account = vi.fn(() => Promise.resolve({ actual: 'a', pinned: 'a' }));
    const h = harness(
      account,
      { STRIPE_SECRET_KEY: KEY, APP_ENV: 'production' },
      argv,
    );
    expect(await h.done).toBe(2);
    expect(account).not.toHaveBeenCalled();
    expect(h.run).not.toHaveBeenCalled();
    expect(h.written.size).toBe(0);
    expect(h.err.join('\n')).toMatch(/production/);
  });
});

describe('reading the account id from the key', () => {
  it('returns the id', async () => {
    const stripe = {
      accounts: { retrieveCurrent: () => Promise.resolve({ id: 'acct_1' }) },
    };
    expect(await readAccountId(stripe, (t) => t)).toBe('acct_1');
  });

  it('turns a permission error into a refusal naming the permission, without the key', async () => {
    const denied = Object.assign(new Error(`key ${KEY} lacks permission`), {
      type: 'StripePermissionError',
    });
    const stripe = {
      accounts: { retrieveCurrent: () => Promise.reject(denied) },
    };
    const error = await readAccountId(stripe, (t) =>
      t.replaceAll(KEY, '[key]'),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Refused);
    expect((error as Error).message).toMatch(/Account read permission/);
    expect((error as Error).message).not.toContain(KEY);
  });
});
