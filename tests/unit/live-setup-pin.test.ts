import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PINNED_ACCOUNTS, SANDBOX_ACCOUNT_ID } from '../../src/env/guard';
import { run } from '../../src/stripe/cli';
import { FakeStripe } from '../../src/stripe/fake';
import {
  BEFORE,
  siteFileWith,
  withLiveDigest,
  workshopInput,
} from './stripe-support';

const workshopsDir = mkdtempSync(path.join(tmpdir(), 'live-pin-'));
writeFileSync(
  path.join(workshopsDir, 'one.json'),
  JSON.stringify(workshopInput),
);
const siteFile = siteFileWith({});

const liveKey = ['rk', 'live', 'SECRETSECRET1234567890'].join('_');
const env = { APP_ENV: 'production', STRIPE_SECRET_KEY: liveKey };
const LIVE_ACCOUNT = 'acct_1UotGCBgKkXm2pI9';

const pins = PINNED_ACCOUNTS as Record<string, string | undefined>;
const shipped = pins.production;
afterEach(() => {
  pins.production = shipped;
});

async function liveRun(
  argv: string[],
  fake: FakeStripe,
): Promise<{
  made: number;
  lines: string[];
  outcome: Awaited<ReturnType<typeof run>>;
}> {
  const flags = await withLiveDigest(argv, async (dry) => {
    return (await liveRun(dry, fake)).lines;
  });
  const lines: string[] = [];
  let made = 0;
  const outcome = await run({
    argv: flags,
    env,
    workshopsDir,
    siteFile,
    now: BEFORE,
    createGateway: () => {
      made += 1;
      return fake;
    },
    out: (line) => lines.push(line),
  });
  return { made, lines, outcome };
}

describe('the live path and the production account pin', () => {
  it('the repository pins production to the organiser live account, not the sandbox', () => {
    expect(shipped).toBe(LIVE_ACCOUNT);
    expect(shipped).not.toBe(SANDBOX_ACCOUNT_ID);
  });

  it.each([[['--check']], [['--apply', '--expect-digest', 'a'.repeat(64)]]])(
    'with the pin unset, %j stops before any Stripe call and says why',
    async (mode) => {
      pins.production = undefined;
      const fake = new FakeStripe(LIVE_ACCOUNT);
      let made = 0;
      await expect(
        run({
          argv: ['--live', ...mode],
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
      ).rejects.toThrow(/no Stripe account is pinned for production/);
      expect(made).toBe(0);
      expect(fake.writeCalls).toBe(0);
      expect(fake.state.products.size).toBe(0);
    },
  );

  it('with the live pin, the apply goes on and writes to the live account', async () => {
    const fake = new FakeStripe(LIVE_ACCOUNT);
    const { made, lines } = await liveRun(['--live', '--apply'], fake);
    expect(made).toBe(1);
    expect(fake.writeCalls).toBeGreaterThan(0);
    expect(fake.state.links.size).toBeGreaterThan(0);
    expect(lines.join('\n')).toContain(`account=${LIVE_ACCOUNT}`);
    expect(lines.join('\n')).not.toContain(liveKey);
  });

  it('a key from the sandbox account is refused in production before a write', async () => {
    const fake = new FakeStripe(SANDBOX_ACCOUNT_ID);
    await expect(liveRun(['--live', '--apply'], fake)).rejects.toThrow(
      new RegExp(
        `belongs to ${SANDBOX_ACCOUNT_ID}, but production is pinned to ${LIVE_ACCOUNT}`,
      ),
    );
    expect(fake.writeCalls).toBe(0);
  });

  it('the first verify reports drift on a fresh account, and the sync then makes the second verify clean', async () => {
    const fake = new FakeStripe(LIVE_ACCOUNT);
    const first = await liveRun(['--live', '--check'], fake);
    expect(first.outcome.drifted).toBeGreaterThan(0);
    expect(fake.writeCalls).toBe(0);
    await liveRun(['--live', '--apply'], fake);
    const last = await liveRun(['--live', '--check'], fake);
    expect(last.outcome.drifted).toBe(0);
  });
  it('a second full --live --apply --archive-strays run makes zero writes', async () => {
    const fake = new FakeStripe(LIVE_ACCOUNT);
    fake.state.products.set('prod_copy', {
      id: 'prod_copy',
      name: 'beginner  HEELS workshop',
      active: true,
    });
    fake.state.products.set('prod_hers', {
      id: 'prod_hers',
      name: 'Her own class',
      active: true,
    });
    const argv = ['--live', '--apply', '--archive-strays'];
    const first = await liveRun(argv, fake);
    expect(first.outcome.writeCalls).toBeGreaterThan(0);
    expect(fake.state.products.get('prod_copy')?.active).toBe(false);
    const calls = fake.calls.length;
    const state = JSON.stringify([
      [...fake.state.products],
      [...fake.state.prices],
      [...fake.state.links],
      [...fake.state.promos],
      [...fake.state.coupons],
    ]);
    fake.writeCalls = 0;
    const second = await liveRun(argv, fake);
    expect(second.outcome.writeCalls).toBe(0);
    expect(fake.writeCalls).toBe(0);
    expect(
      fake.calls.slice(calls).filter((c) => !/^(get|list|account)/.test(c)),
    ).toEqual([]);
    expect(second.lines.join('\n')).toContain('write calls: 0');
    expect(second.lines.join('\n')).toContain('strays archived: 0');
    expect(
      JSON.stringify([
        [...fake.state.products],
        [...fake.state.prices],
        [...fake.state.links],
        [...fake.state.promos],
        [...fake.state.coupons],
      ]),
    ).toBe(state);
  });
  it('a promotion code that is not ours survives a full --live --apply --archive-strays run', async () => {
    const fake = new FakeStripe(LIVE_ACCOUNT);
    const hers = {
      id: 'promo_hers',
      active: true,
      couponId: 'her-own-coupon',
      couponManaged: false,
      workshop: null,
      expiresAt: null,
      maxRedemptions: null,
      timesRedeemed: 0,
    };
    fake.state.promos.set(hers.id, { ...hers });
    const run = await liveRun(['--live', '--apply', '--archive-strays'], fake);
    expect(run.outcome.writeCalls).toBeGreaterThan(0);
    expect(fake.state.promos.get(hers.id)).toEqual(hers);
    expect(fake.calls).not.toContain('setPromoActive');
    expect(fake.calls).not.toContain('setPromoCodeActive');
    expect(run.lines.join('\n')).not.toContain('~ promo code  promo_hers');
  });
});
