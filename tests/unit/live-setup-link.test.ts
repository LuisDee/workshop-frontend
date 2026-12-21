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

const workshopsDir = mkdtempSync(path.join(tmpdir(), 'live-link-'));
writeFileSync(
  path.join(workshopsDir, 'one.json'),
  JSON.stringify(workshopInput),
);
const siteFile = siteFileWith({ url: 'https://workshop.dance' });
const liveKey = ['rk', 'live', 'SECRETSECRET1234567890'].join('_');
const LIVE_ACCOUNT = 'acct_1UotGCBgKkXm2pI9';
const LINE =
  'link: left to the organiser (Dashboard > Settings > Payment methods)';

async function live(
  argv: string[],
  fake: FakeStripe,
): Promise<{
  lines: string[];
  text: string;
  outcome: Awaited<ReturnType<typeof run>>;
}> {
  const flags = await withLiveDigest(argv, async (dry) => {
    return (await live(dry, fake)).lines;
  });
  const lines: string[] = [];
  const outcome = await run({
    argv: ['--live', ...flags],
    env: { APP_ENV: 'production', STRIPE_SECRET_KEY: liveKey },
    workshopsDir,
    siteFile,
    now: BEFORE,
    createGateway: () => fake,
    out: (line) => lines.push(line),
  });
  return { lines, text: lines.join('\n'), outcome };
}

const linkOnFake = () => {
  const fake = new FakeStripe(LIVE_ACCOUNT);
  fake.state.linkSetting.value = 'on';
  return fake;
};

describe('--live leaves the organiser account-wide payment settings alone', () => {
  it.each([[['--apply']], [['--apply', '--archive-strays']], [[]]])(
    'sync %j makes no payment method configuration call and prints one line',
    async (argv) => {
      const fake = linkOnFake();
      const { lines } = await live(argv, fake);
      expect(fake.calls).not.toContain('switchLinkOff');
      expect(fake.calls).not.toContain('getLinkAtCheckout');
      expect(fake.state.linkSetting.value).toBe('on');
      expect(lines.filter((l) => l.includes('link:'))).toEqual([LINE]);
      expect(lines.join('\n')).not.toContain('link.display_preference');
    },
  );

  it('verify reports Link as information, exits clean when the fake has Link on', async () => {
    const fake = linkOnFake();
    await live(['--apply'], fake);
    fake.calls.length = 0;
    const { outcome, text } = await live(['--check'], fake);
    expect(outcome.drifted).toBe(0);
    expect(outcome.writeCalls).toBe(0);
    expect(text).toContain(LINE);
    expect(text).toMatch(/\nin sync$/);
    expect(fake.calls).not.toContain('getLinkAtCheckout');
  });
});
