import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SANDBOX_ACCOUNT_ID } from '../../src/env/guard';
import { run } from '../../src/stripe/cli';
import { FakeStripe } from '../../src/stripe/fake';
import {
  BEFORE,
  LIVE_SITE,
  siteFileWith,
  workshopInput,
} from './stripe-support';

const workshopsDir = mkdtempSync(path.join(tmpdir(), 'live-digest-'));
writeFileSync(
  path.join(workshopsDir, 'one.json'),
  JSON.stringify(workshopInput),
);
const liveKey = ['rk', 'live', 'SECRETSECRET1234567890'].join('_');
const LIVE_ACCOUNT = 'acct_1UotGCBgKkXm2pI9';
const HEX = 'a'.repeat(64);

function attempt(
  argv: string[],
  env: Record<string, string>,
  account: string = LIVE_ACCOUNT,
) {
  const fake = new FakeStripe(account);
  const lines: string[] = [];
  let made = 0;
  const outcome = run({
    argv,
    env,
    workshopsDir,
    siteFile: siteFileWith({
      url: LIVE_SITE,
      sandboxUrl: 'https://sandbox.workers.example',
    }),
    now: BEFORE,
    createGateway: () => {
      made += 1;
      return fake;
    },
    out: (line) => lines.push(line),
  });
  return { outcome, fake, lines, made: () => made };
}

const live = { APP_ENV: 'production', STRIPE_SECRET_KEY: liveKey };

describe('--live --apply needs the digest of a dry run', () => {
  it.each([
    [['--live', '--apply']],
    [['--apply', '--live']],
    [['--live', '--apply', '--archive-strays']],
  ])(
    '%j is refused at flag parsing, before any gateway, naming the flag and the dry run',
    async (argv) => {
      const { outcome, fake, made } = attempt(argv, live);
      const error = await outcome.catch((e: unknown) => e as Error);
      expect(error).toBeInstanceOf(Error);
      const message = (error as Error).message;
      expect(message).not.toContain('\n');
      expect(message).toContain('--expect-digest');
      expect(message).toContain('dry run');
      expect(made()).toBe(0);
      expect(fake.calls).toEqual([]);
      expect(fake.writeCalls).toBe(0);
    },
  );

  it('the dry run and the verify need no digest', async () => {
    for (const argv of [['--live'], ['--live', '--check']]) {
      const { outcome, made } = attempt(argv, live);
      await outcome;
      expect(made()).toBe(1);
    }
  });

  it('the dry run digest is accepted by --live --apply', async () => {
    const dry = attempt(['--live'], live);
    await dry.outcome;
    const digest = dry.lines
      .find((l) => l.startsWith('plan digest: '))
      ?.slice('plan digest: '.length);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    const { outcome, fake } = attempt(
      ['--live', '--apply', '--expect-digest', digest ?? ''],
      live,
    );
    await outcome;
    expect(fake.writeCalls).toBeGreaterThan(0);
  });

  it('a wrong digest still writes nothing', async () => {
    const { outcome, fake } = attempt(
      ['--live', '--apply', '--expect-digest', HEX],
      live,
    );
    await expect(outcome).rejects.toThrow(/the plan changed/);
    expect(fake.writeCalls).toBe(0);
  });

  it('a sandbox apply needs no digest', async () => {
    const { outcome, made } = attempt(
      ['--apply'],
      { STRIPE_SECRET_KEY: ['rk', 'test', 'SECRETSECRET1234567890'].join('_') },
      SANDBOX_ACCOUNT_ID,
    );
    await outcome;
    expect(made()).toBe(1);
  });
});
