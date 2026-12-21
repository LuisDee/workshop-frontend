import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { run } from '../../src/stripe/cli';
import { FakeStripe } from '../../src/stripe/fake';
import {
  BEFORE,
  siteFileWith,
  withLiveDigest,
  workshopInput,
} from './stripe-support';

const workshopsDir = mkdtempSync(path.join(tmpdir(), 'live-key-'));
writeFileSync(
  path.join(workshopsDir, 'one.json'),
  JSON.stringify(workshopInput),
);
const siteFile = siteFileWith({});
const LIVE_ACCOUNT = 'acct_1UotGCBgKkXm2pI9';
const BODY = 'SECRETSECRET1234567890';

function liveRun(prefix: string) {
  const fake = new FakeStripe(LIVE_ACCOUNT);
  let made = 0;
  const env = { APP_ENV: 'production', STRIPE_SECRET_KEY: `${prefix}${BODY}` };
  const go = async (argv: string[], count: boolean) => {
    const lines: string[] = [];
    await run({
      argv,
      env,
      workshopsDir,
      siteFile,
      now: BEFORE,
      createGateway: () => {
        if (count) made += 1;
        return fake;
      },
      out: (line) => lines.push(line),
    });
    return lines;
  };
  const outcome = withLiveDigest(['--live', '--apply'], (dry) =>
    go(dry, false),
  ).then((argv) => go(argv, true));
  return { outcome, fake, made: () => made };
}

describe('--live takes a restricted key only', () => {
  it('refuses a full secret key before any gateway exists, naming the prefix and not the key', async () => {
    const { outcome, fake, made } = liveRun('sk_live_');
    const error = await outcome.catch((e: unknown) => String(e));
    expect(error).toContain(
      '--live needs a restricted key (rk_live_), got sk_live_',
    );
    expect(error).not.toContain(BODY);
    expect(made()).toBe(0);
    expect(fake.calls).toEqual([]);
  });

  it('accepts a restricted key', async () => {
    const { outcome, made } = liveRun('rk_live_');
    await outcome;
    expect(made()).toBe(1);
  });
});
