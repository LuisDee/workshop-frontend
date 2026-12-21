import { fakeKey } from './fake-keys';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { main } from '../../scripts/lib/sandbox-run/cli.mjs';
import { PLAN } from '../../scripts/lib/sandbox-run/plan.mjs';
import { row } from '../../scripts/lib/sandbox-run/output.mjs';

const SANDBOX =
  'https://sandbox-workshop-frontend.luisdeburnaybastos.workers.dev';
const KEY = fakeKey('sk_test_', '51AbCdEfGhIjKlMnOp');

function harness(
  argv: string[],
  env: Record<string, string | undefined>,
  rows = [row('home', true, 'ok')],
) {
  const out: string[] = [];
  const err: string[] = [];
  const written = new Map<string, string>();
  const run = vi.fn(() =>
    Promise.resolve({
      rows,
      redact: (t: string) => t.replaceAll('SECRETCODE', '[hidden]'),
    }),
  );
  const done = main({
    argv,
    env,
    sandboxUrl: SANDBOX,
    plan: PLAN,
    out: (t) => out.push(t),
    err: (t) => err.push(t),
    write: (f, t) => written.set(f, t),
    now: () => new Date('2027-01-01T00:00:00Z'),
    account: () => Promise.resolve({ actual: 'acct_x', pinned: 'acct_x' }),
    run,
  });
  return { done, out, err, written, run };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('npm run sandbox:run --dry', () => {
  it('prints the plan and makes no network call', async () => {
    const fetchStub = vi.fn(() => {
      throw new Error('network used');
    });
    vi.stubGlobal('fetch', fetchStub);
    const h = harness(['--dry', '--site', SANDBOX, '--out', '/tmp/o'], {
      STRIPE_SECRET_KEY: KEY,
    });
    expect(await h.done).toBe(0);
    expect(h.out.join('\n')).toContain('free-booking');
    expect(h.out.join('\n')).not.toContain(KEY);
    expect(h.run).not.toHaveBeenCalled();
    expect(fetchStub).not.toHaveBeenCalled();
    expect(h.written.size).toBe(0);
  });
});

describe('refusals happen before any request', () => {
  it.each([
    [
      'another host',
      ['--site', 'https://workshop.example', '--out', '/tmp/o'],
      { STRIPE_SECRET_KEY: KEY },
    ],
    [
      'a lookalike host',
      ['--site', `${SANDBOX}.evil.com`, '--out', '/tmp/o'],
      { STRIPE_SECRET_KEY: KEY },
    ],
    [
      'a live key',
      ['--site', SANDBOX, '--out', '/tmp/o'],
      { STRIPE_SECRET_KEY: fakeKey('sk_live_', '51AbCdEfGhIjKlMnOp') },
    ],
    ['no key', ['--site', SANDBOX, '--out', '/tmp/o'], {}],
    ['no site', ['--out', '/tmp/o'], { STRIPE_SECRET_KEY: KEY }],
    ['no out', ['--site', SANDBOX], { STRIPE_SECRET_KEY: KEY }],
    [
      'an unknown flag',
      ['--site', SANDBOX, '--out', '/tmp/o', '--wide', 'x'],
      { STRIPE_SECRET_KEY: KEY },
    ],
  ])('%s', async (_name, argv, env) => {
    const h = harness(argv, env);
    expect(await h.done).not.toBe(0);
    expect(h.run).not.toHaveBeenCalled();
    expect(h.written.size).toBe(0);
    expect(h.err.join('\n')).not.toContain('sk_live_51');
  });

  it('applies the site and key checks to --dry as well', async () => {
    expect(
      await harness(['--dry', '--site', 'https://workshop.example'], {}).done,
    ).not.toBe(0);
    expect(
      await harness(['--dry', '--site', SANDBOX], {
        STRIPE_SECRET_KEY: fakeKey('rk_live_', '51AbCdEfGhIjKlMnOp'),
      }).done,
    ).not.toBe(0);
  });
});

describe('a run', () => {
  it('writes results.json and summary.md redacted and exits 0 when every row passes', async () => {
    const h = harness(
      ['--site', SANDBOX, '--out', '/tmp/o', '--test-link', 'plink_x'],
      { STRIPE_SECRET_KEY: KEY },
      [row('home', true, 'code SECRETCODE shown')],
    );
    expect(await h.done).toBe(0);
    expect(h.run).toHaveBeenCalledWith({
      site: SANDBOX,
      out: '/tmp/o',
      env: { STRIPE_SECRET_KEY: KEY, SANDBOX_TEST_LINK_ID: 'plink_x' },
    });
    const results = JSON.parse(h.written.get('results.json') ?? '{}') as {
      pass: boolean;
    };
    expect(results.pass).toBe(true);
    expect(h.written.get('results.json')).not.toContain('SECRETCODE');
    expect(h.written.get('summary.md')).not.toContain('SECRETCODE');
  });

  it('exits non-zero when any row fails, and still writes both files', async () => {
    const h = harness(
      ['--site', SANDBOX, '--out', '/tmp/o'],
      { STRIPE_SECRET_KEY: KEY },
      [row('home', true, 'ok'), row('buy', false, 'no')],
    );
    expect(await h.done).not.toBe(0);
    expect([...h.written.keys()].sort()).toEqual([
      'results.json',
      'summary.md',
    ]);
  });
});

describe('a run that throws', () => {
  it('still writes a failing results.json and summary.md, without the key, and exits non-zero', async () => {
    const err: string[] = [];
    const written = new Map<string, string>();
    const code = await main({
      argv: ['--site', SANDBOX, '--out', '/tmp/o'],
      env: { STRIPE_SECRET_KEY: KEY },
      sandboxUrl: SANDBOX,
      plan: PLAN,
      out: () => undefined,
      err: (t) => err.push(t),
      write: (f, t) => written.set(f, t),
      now: () => new Date('2027-01-01T00:00:00Z'),
      account: () => Promise.resolve({ actual: 'acct_x', pinned: 'acct_x' }),
      run: () => Promise.reject(new Error(`browser launch failed for ${KEY}`)),
    });
    expect(code).toBe(1);
    const results = JSON.parse(written.get('results.json') ?? '{}') as {
      pass: boolean;
      rows: { id: string; pass: boolean; saw: string }[];
    };
    expect(results.pass).toBe(false);
    expect(results.rows[0]).toMatchObject({ id: 'run', pass: false });
    expect(results.rows[0]?.saw).toMatch(/browser launch failed/);
    expect(written.get('summary.md')).toContain('FAIL');
    for (const text of [...written.values(), ...err])
      expect(text).not.toContain(KEY);
  });
});
