import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PINNED_ACCOUNTS } from '../../src/env/guard';
import { run } from '../../src/stripe/cli';
import { FakeStripe } from '../../src/stripe/fake';
import { BEFORE, siteFileWith, workshopInput } from './stripe-support';

const workshopsDir = mkdtempSync(path.join(tmpdir(), 'live-pin-'));
writeFileSync(
  path.join(workshopsDir, 'one.json'),
  JSON.stringify(workshopInput),
);
const siteFile = siteFileWith({});

const liveKey = ['rk', 'live', 'SECRETSECRET1234567890'].join('_');
const env = { APP_ENV: 'production', STRIPE_SECRET_KEY: liveKey };
const LIVE_ACCOUNT = 'acct_livepinfortest';

const pins = PINNED_ACCOUNTS as Record<string, string | undefined>;
const original = pins.production;
afterEach(() => {
  pins.production = original;
});

async function liveRun(argv: string[], fake: FakeStripe) {
  const lines: string[] = [];
  let made = 0;
  const outcome = await run({
    argv,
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
  it('the repository ships with no production pin, so the live job cannot reach Stripe yet', () => {
    expect(original).toBeUndefined();
  });

  it.each([['--check'], ['--apply']])(
    'with the pin unset, %s stops before any Stripe call and says why',
    async (mode) => {
      pins.production = undefined;
      const fake = new FakeStripe(LIVE_ACCOUNT);
      let made = 0;
      await expect(
        run({
          argv: ['--live', mode],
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

  it('with the pin set, the apply goes on and writes to the pinned account', async () => {
    pins.production = LIVE_ACCOUNT;
    const fake = new FakeStripe(LIVE_ACCOUNT);
    const { made, lines } = await liveRun(['--live', '--apply'], fake);
    expect(made).toBe(1);
    expect(fake.writeCalls).toBeGreaterThan(0);
    expect(fake.state.links.size).toBeGreaterThan(0);
    expect(lines.join('\n')).toContain(`account=${LIVE_ACCOUNT}`);
    expect(lines.join('\n')).not.toContain(liveKey);
  });

  it('with the pin set, a key from another account is refused before a write', async () => {
    pins.production = LIVE_ACCOUNT;
    const fake = new FakeStripe('acct_someoneelse');
    await expect(liveRun(['--live', '--apply'], fake)).rejects.toThrow(
      /belongs to acct_someoneelse, but production is pinned to/,
    );
    expect(fake.writeCalls).toBe(0);
  });

  it('the first verify reports drift on a fresh account, and the sync then makes the second verify clean', async () => {
    pins.production = LIVE_ACCOUNT;
    const fake = new FakeStripe(LIVE_ACCOUNT);
    const first = await liveRun(['--live', '--check'], fake);
    expect(first.outcome.drifted).toBeGreaterThan(0);
    expect(fake.writeCalls).toBe(0);
    await liveRun(['--live', '--apply'], fake);
    const last = await liveRun(['--live', '--check'], fake);
    expect(last.outcome.drifted).toBe(0);
  });
});
