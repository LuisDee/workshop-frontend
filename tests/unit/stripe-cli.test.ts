import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Stripe from 'stripe';
import { describe, expect, it } from 'vitest';
import { redactKey } from '../../src/env/guard';
import { run } from '../../src/stripe/cli';
import { FakeStripe } from '../../src/stripe/fake';
import { StripePermissionDenied } from '../../src/stripe/gateway';
import { createRealGateway, type StripeClient } from '../../src/stripe/real';
import {
  activeLinkOf,
  AFTER,
  BEFORE,
  siteFileWith,
  withTestBooking,
  workshopInput,
} from './stripe-support';

const workshopsDir = mkdtempSync(path.join(tmpdir(), 'workshops-'));
writeFileSync(
  path.join(workshopsDir, 'one.json'),
  JSON.stringify(workshopInput),
);

const testBookingDir = mkdtempSync(path.join(tmpdir(), 'workshops-tb-'));
writeFileSync(
  path.join(testBookingDir, 'one.json'),
  JSON.stringify({ ...workshopInput, ...withTestBooking }),
);

const key = ['rk', 'test', 'SECRETSECRET1234567890'].join('_');
const liveKey = ['rk', 'live', 'SECRETSECRET1234567890'].join('_');

async function sync(
  argv: string[],
  env: Record<string, string>,
  fake = new FakeStripe(),
  dir = workshopsDir,
  site = siteFile,
  now = BEFORE,
) {
  const lines: string[] = [];
  let made = 0;
  const result = await run({
    argv,
    env,
    workshopsDir: dir,
    siteFile: site,
    now,
    createGateway: () => {
      made += 1;
      return fake;
    },
    out: (line) => lines.push(line),
  });
  return { text: lines.join('\n'), fake, made, result };
}

const sandboxSite = 'https://sandbox.workers.example';
const sandbox = { STRIPE_SECRET_KEY: key };
const siteFile = siteFileWith({ sandboxUrl: sandboxSite });

describe('stripe:sync run', () => {
  it('dry run plans every object, prints the diff and writes nothing', async () => {
    const { text, fake } = await sync([], sandbox);
    expect(text).toContain('dry run');
    expect(text).toContain('account=acct_1Uot77PUNjop5cR2');
    expect(text).toContain('+ product  workshop-beginner-heels-workshop');
    expect(text).toContain(
      '+ price  USD 65.00  lookup_key=beginner-heels-2027-01-23',
    );
    expect(text).toContain(
      '+ price  USD 50.00  lookup_key=beginner-heels-2027-01-23-early',
    );
    expect(text).toContain('+ link early  limit=49');
    expect(text).toContain('+ link standard  limit=1');
    expect(text).not.toContain('coupon');
    expect(text).not.toContain('promo code');
    expect(text).toContain('write calls: 0');
    expect(fake.writeCalls).toBe(0);
  });

  it('apply writes, prints one plain buy link per tier, and a second apply changes nothing', async () => {
    const fake = new FakeStripe();
    const first = await sync(['--apply'], sandbox, fake);
    expect(first.text).toMatch(
      /buy link early: https:\/\/buy\.stripe\.com\/test_plink_\d+\n/,
    );
    expect(first.text).toMatch(
      /buy link standard: https:\/\/buy\.stripe\.com\/test_plink_\d+\n/,
    );
    expect(first.text).not.toContain('prefilled_promo_code');
    expect(first.text).toContain('write calls: 5');
    const second = await sync(['--apply'], sandbox, fake);
    expect(second.text).toContain('no changes');
    expect(second.text).toContain('write calls: 0');
    expect(second.result.writeCalls).toBe(0);
  });

  it('puts the site url into the redirect', async () => {
    const { fake } = await sync(
      ['--apply', '--site-url', 'https://dance.example/'],
      sandbox,
    );
    expect([...fake.state.links.values()][0]?.redirectUrl).toBe(
      'https://dance.example/thanks/?session_id={CHECKOUT_SESSION_ID}',
    );
  });

  it('never prints the key', async () => {
    const { text } = await sync(['--apply'], sandbox);
    expect(text).not.toContain(key);
    expect(text).not.toContain('SECRETSECRET');
  });
});

describe('the link return url', () => {
  const localLink = async () => {
    const fake = new FakeStripe();
    await sync(
      ['--apply', '--site-url', 'http://localhost:4321'],
      sandbox,
      fake,
    );
    return fake;
  };

  it('verify exits with drift and names the return url when the link returns to localhost', async () => {
    const fake = await localLink();
    const { text, result } = await sync(['--check'], sandbox, fake);
    expect(result.drifted).toBeGreaterThan(0);
    expect(text).toContain('success_url');
    expect(text).toContain('http://localhost:4321/thanks/');
    expect(text).toContain(`${sandboxSite}/thanks/`);
  });

  it('verify passes when the link returns to sandboxUrl', async () => {
    const fake = new FakeStripe();
    await sync(['--apply'], sandbox, fake);
    const { text, result } = await sync(['--check'], sandbox, fake);
    expect(result.drifted).toBe(0);
    expect(text).toContain('in sync');
  });

  it('is an error, with no gateway made, when there is no flag and no sandboxUrl', async () => {
    const fake = new FakeStripe();
    await expect(
      sync(['--check'], sandbox, fake, workshopsDir, siteFileWith({})),
    ).rejects.toThrow(/no site url/);
    expect(fake.calls).toEqual([]);
  });

  it('--site-url overrides sandboxUrl', async () => {
    const { fake } = await sync(
      ['--apply', '--site-url', 'https://other.example'],
      sandbox,
    );
    expect([...fake.state.links.values()][0]?.redirectUrl).toBe(
      'https://other.example/thanks/?session_id={CHECKOUT_SESSION_ID}',
    );
  });

  it('--live refuses --site-url', async () => {
    await expect(
      sync(['--live', '--check', '--site-url', 'http://localhost:4321'], {
        APP_ENV: 'production',
        STRIPE_SECRET_KEY: liveKey,
      }),
    ).rejects.toThrow(/--live takes its site url from the site file/);
  });
});

describe('stripe:sync --apply beside a code that is not ours', () => {
  const foreign = {
    id: 'promo_hers',
    active: true,
    couponId: 'her-own-coupon',
    couponManaged: false,
    workshop: null,
    expiresAt: null,
    maxRedemptions: null,
    timesRedeemed: 0,
  };

  it('leaves it active, writes nothing to it, and names it by id', async () => {
    const fake = new FakeStripe();
    fake.state.promos.set(foreign.id, { ...foreign });
    const first = await sync(['--apply'], sandbox, fake, testBookingDir);
    expect(fake.state.promos.get(foreign.id)).toEqual(foreign);
    expect(fake.calls).not.toContain('setPromoCodeActive');
    expect(first.text).toContain('left alone: promo_hers');
    expect(first.text).not.toContain('~ promo code  promo_hers');

    const writes = fake.writeCalls;
    const second = await sync(['--apply'], sandbox, fake, testBookingDir);
    expect(fake.writeCalls).toBe(writes);
    expect(second.text).toContain('write calls: 0');
    expect(fake.state.promos.get(foreign.id)).toEqual(foreign);
  });

  it('refuses --live with a key from another account before any write exists', async () => {
    const fake = new FakeStripe();
    fake.state.promos.set(foreign.id, { ...foreign });
    await expect(
      sync(
        ['--live', '--apply', '--expect-digest', '0'.repeat(64)],
        { APP_ENV: 'production', STRIPE_SECRET_KEY: liveKey },
        fake,
        testBookingDir,
      ),
    ).rejects.toThrow(/the key belongs to acct_/);
    expect(fake.writeCalls).toBe(0);
    expect(fake.state.promos.get(foreign.id)).toEqual(foreign);
  });
});

describe('stripe:sync refusals', () => {
  const refusals: [string, string[], Record<string, string>, RegExp][] = [
    [
      'a live key in a development environment',
      [],
      { STRIPE_SECRET_KEY: liveKey },
      /secret-key-mode/,
    ],
    [
      'production without --live',
      [],
      { APP_ENV: 'production', STRIPE_SECRET_KEY: liveKey },
      /needs --live/,
    ],
    [
      '--live outside production',
      ['--live'],
      sandbox,
      /--live needs APP_ENV=production/,
    ],
    ['a missing key', [], {}, /STRIPE_SECRET_KEY is missing/],
    ['an unknown flag', ['--force'], sandbox, /unknown flag --force/],
  ];

  it.each(refusals)(
    'refuses %s before any gateway exists',
    async (_n, argv, env, message) => {
      const fake = new FakeStripe();
      let made = 0;
      await expect(
        run({
          argv,
          env,
          workshopsDir,
          siteFile,
          now: BEFORE,
          createGateway: () => {
            made += 1;
            return fake;
          },
          out: () => undefined,
        }),
      ).rejects.toThrow(message);
      expect(made).toBe(0);
      expect(fake.calls).toEqual([]);
    },
  );

  it('refuses a key from another account after one read and makes no other call', async () => {
    const fake = new FakeStripe('acct_someoneelse');
    await expect(sync(['--apply'], sandbox, fake)).rejects.toThrow(
      /acct_someoneelse.*pinned to acct_1Uot77PUNjop5cR2/,
    );
    expect(fake.calls).toEqual(['account']);
  });

  it('rejects an invalid workshop file with the schema message, before any gateway', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'bad-workshops-'));
    writeFileSync(
      path.join(dir, 'bad.json'),
      JSON.stringify({ ...workshopInput, price: -1 }),
    );
    const fake = new FakeStripe();
    await expect(sync([], sandbox, fake, dir)).rejects.toThrow(
      /bad\.json.*price/s,
    );
    expect(fake.calls).toEqual([]);
  });
});

describe('the buy links after the cut-off', () => {
  it('prints only the standard link, and turns the early link off', async () => {
    const fake = new FakeStripe();
    await sync(['--apply'], sandbox, fake);
    const after = await sync(
      ['--apply'],
      sandbox,
      fake,
      workshopsDir,
      siteFile,
      AFTER,
    );
    expect(after.text).toMatch(/buy link standard: https:\/\/buy\.stripe\.com/);
    expect(after.text).not.toContain('buy link early');
    expect(after.text).toMatch(/- link {2}plink_\d+ {2}deactivate/);
    expect([...fake.state.links.values()].filter((l) => l.active)).toHaveLength(
      1,
    );
  });

  it('distinguishes a closed early link from a missing one', async () => {
    const { fake } = await sync(['--apply'], sandbox);
    fake.sell(activeLinkOf(fake, 'early').id, workshopInput.capacity - 1);
    const { text } = await sync([], sandbox, fake);
    expect(text).toContain('buy link early: closed');
  });

  it('prints a missing tier as not created yet on a dry run', async () => {
    const { text } = await sync([], sandbox);
    expect(text).toContain('buy link early: not created yet');
    expect(text).toContain('buy link standard: not created yet');
  });
});

describe('the real gateway', () => {
  const client = (error: Error) =>
    ({
      accounts: { retrieve: () => Promise.reject(error) },
    }) as unknown as StripeClient;

  it('names the call and the permission, and never leaks the key', async () => {
    const error = new Stripe.errors.StripePermissionError({
      message: `The provided key '${key}' does not have the required permissions: connected_account_read`,
      type: 'invalid_request_error',
      code: 'more_permissions_required',
    });
    const gateway = createRealGateway(key, client(error));
    const thrown: unknown = await gateway.account().catch((e: unknown) => e);
    expect(thrown).toBeInstanceOf(StripePermissionDenied);
    const { message } = thrown as StripePermissionDenied;
    expect(message).toContain('account');
    expect(message).toContain('connected_account_read');
    expect(message).toContain(redactKey(key));
    expect(message).not.toContain(key);
  });

  it('redacts the key from any other failure', async () => {
    const gateway = createRealGateway(
      key,
      client(new Error(`boom ${key} boom`)),
    );
    const thrown: unknown = await gateway.account().catch((e: unknown) => e);
    expect((thrown as Error).message).not.toContain(key);
    expect((thrown as Error).message).toContain(redactKey(key));
  });
});

describe('the key never leaves a run', () => {
  const body = 'LEAKLEAKLEAK9876543210';
  const secret = ['rk', 'test', body].join('_');
  const liveSecret = ['rk', 'live', body].join('_');

  async function outcome(
    argv: string[],
    env: Record<string, string>,
    fake = new FakeStripe(),
  ) {
    const lines: string[] = [];
    const thrown: unknown = await run({
      argv,
      env,
      workshopsDir,
      siteFile,
      now: BEFORE,
      createGateway: () => fake,
      out: (line) => lines.push(line),
    }).then(
      () => undefined,
      (e: unknown) => e,
    );
    return { lines, message: thrown instanceof Error ? thrown.message : '' };
  }

  class LeakyGateway extends FakeStripe {
    override account(): Promise<{ id: string }> {
      return Promise.reject(new Error(`Stripe said no to ${secret}`));
    }
  }

  const paths: [string, string[], Record<string, string>, FakeStripe][] = [
    [
      'an environment guard refusal',
      [],
      { STRIPE_SECRET_KEY: liveSecret },
      new FakeStripe(),
    ],
    [
      'production without --live',
      [],
      { APP_ENV: 'production', STRIPE_SECRET_KEY: liveSecret },
      new FakeStripe(),
    ],
    [
      'an account mismatch',
      [],
      { STRIPE_SECRET_KEY: secret },
      new FakeStripe('acct_someoneelse'),
    ],
    [
      'a gateway that throws the key',
      ['--apply'],
      { STRIPE_SECRET_KEY: secret },
      new LeakyGateway(),
    ],
    [
      'an unknown flag next to a key',
      ['--force'],
      { STRIPE_SECRET_KEY: secret },
      new FakeStripe(),
    ],
    [
      'a run that succeeds',
      ['--apply'],
      { STRIPE_SECRET_KEY: secret },
      new FakeStripe(),
    ],
  ];

  it.each(paths)(
    'keeps the key body out of stdout and the thrown message on %s',
    async (_name, argv, env, fake) => {
      const { lines, message } = await outcome(argv, env, fake);
      expect(lines.join('\n')).not.toContain(body);
      expect(message).not.toContain(body);
    },
  );

  it('shows the redacted key when the gateway throws it, so the reader can tell which key', async () => {
    const { message } = await outcome(
      ['--apply'],
      { STRIPE_SECRET_KEY: secret },
      new LeakyGateway(),
    );
    expect(message).toContain(redactKey(secret));
  });

  it('redacts a secret that has no key shape when it is the configured key', async () => {
    const odd = 'weirdsecretvalue123456';
    const { message } = await outcome(
      ['--apply'],
      { STRIPE_SECRET_KEY: odd },
      new FakeStripe(),
    );
    expect(message).not.toContain(odd);
  });
});
