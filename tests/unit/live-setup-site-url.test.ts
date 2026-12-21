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

const workshopsDir = mkdtempSync(path.join(tmpdir(), 'live-site-'));
writeFileSync(
  path.join(workshopsDir, 'one.json'),
  JSON.stringify(workshopInput),
);

const liveKey = ['rk', 'live', 'SECRETSECRET1234567890'].join('_');
const LIVE_ACCOUNT = 'acct_1UotGCBgKkXm2pI9';

function liveRun(url: string, argv = ['--live', '--apply']) {
  const fake = new FakeStripe(LIVE_ACCOUNT);
  const lines: string[] = [];
  let made = 0;
  const go = async (flags: string[], count: boolean) => {
    const out: string[] = [];
    await run({
      argv: flags,
      env: { APP_ENV: 'production', STRIPE_SECRET_KEY: liveKey },
      workshopsDir,
      siteFile: siteFileWith({ url }),
      now: BEFORE,
      createGateway: () => {
        if (count) made += 1;
        return fake;
      },
      out: (line) => {
        out.push(line);
        if (count) lines.push(line);
      },
    });
    return out;
  };
  const outcome = withLiveDigest(argv, (dry) => go(dry, false)).then((flags) =>
    go(flags, true),
  );
  return { outcome, fake, lines, made: () => made };
}

describe('--live needs a real site address', () => {
  it.each([
    ['https://workshop.example', 'workshop.example'],
    ['https://studio.test', 'studio.test'],
    ['https://studio.invalid', 'studio.invalid'],
    ['https://localhost', 'localhost'],
    ['https://sub.localhost', 'sub.localhost'],
    ['https://sandbox-workshop.someone.workers.dev', 'workers.dev'],
    ['https://127.0.0.1', '127.0.0.1'],
    ['https://10.0.0.5', '10.0.0.5'],
    ['https://192.168.1.20:8443', '192.168.1.20'],
    ['https://[::1]', '::1'],
    ['https://[2001:db8::1]', '2001:db8::1'],
    ['https://shop', 'shop'],
    ['http://workshop.dance', 'Invalid URL'],
    ['not a url', 'Invalid URL'],
  ])(
    'refuses %s before any gateway exists and before any write',
    async (url, named) => {
      const { outcome, fake, made } = liveRun(url);
      await expect(outcome).rejects.toThrow(named);
      expect(made()).toBe(0);
      expect(fake.writeCalls).toBe(0);
      expect(fake.calls).toEqual([]);
    },
  );

  it.each([
    ['https://127.0.0.1'],
    ['https://10.0.0.5'],
    ['https://[::1]'],
    ['https://shop'],
  ])(
    'refuses an IP-address host and a dotless host under --live: %s, with no gateway made',
    async (url) => {
      for (const argv of [
        ['--live', '--apply'],
        ['--live', '--check'],
      ]) {
        const { outcome, fake, made } = liveRun(url, argv);
        await expect(outcome).rejects.toThrow(
          /--live needs the real https site address/,
        );
        expect(made()).toBe(0);
        expect(fake.writeCalls).toBe(0);
        expect(fake.calls).toEqual([]);
      }
    },
  );

  it('names the host and never a key', async () => {
    const { outcome } = liveRun('https://workshop.example');
    const error = await outcome.catch((e: unknown) => String(e));
    expect(error).toContain('workshop.example');
    expect(error).not.toContain('rk_live');
  });

  it('refuses on --check too', async () => {
    const { outcome, made } = liveRun('https://workshop.example', [
      '--live',
      '--check',
    ]);
    await expect(outcome).rejects.toThrow('workshop.example');
    expect(made()).toBe(0);
  });

  it.each([
    ['https://localhost:4321'],
    ['https://studio.example'],
    ['https://workshop.dance'],
  ])(
    'refuses --site-url %s under --live, in either order, before any gateway exists',
    async (flagUrl) => {
      for (const argv of [
        ['--live', '--apply', '--site-url', flagUrl],
        ['--site-url', flagUrl, '--live', '--apply'],
      ]) {
        const { outcome, fake, made } = liveRun('https://workshop.dance', argv);
        await expect(outcome).rejects.toThrow('--live takes its site url');
        expect(made()).toBe(0);
        expect(fake.calls).toEqual([]);
      }
    },
  );

  it('accepts a real https address', async () => {
    const { outcome, made } = liveRun('https://workshop.dance');
    await outcome;
    expect(made()).toBe(1);
  });
});
