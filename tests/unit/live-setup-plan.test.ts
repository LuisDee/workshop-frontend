import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { run } from '../../src/stripe/cli';
import { FakeStripe } from '../../src/stripe/fake';
import {
  AFTER,
  BEFORE,
  siteFileWith,
  withLiveDigest,
  workshopInput,
} from './stripe-support';

const workshopsDir = mkdtempSync(path.join(tmpdir(), 'live-plan-'));
writeFileSync(
  path.join(workshopsDir, 'one.json'),
  JSON.stringify(workshopInput),
);
const siteFile = siteFileWith({ url: 'https://workshop.dance' });
const liveKey = ['rk', 'live', 'SECRETSECRET1234567890'].join('_');
const LIVE_ACCOUNT = 'acct_1UotGCBgKkXm2pI9';
const COPY_NAME = 'beginner  HEELS workshop';

async function live(
  argv: string[],
  fake: FakeStripe,
  now = BEFORE,
): Promise<{
  lines: string[];
  text: string;
  outcome: Awaited<ReturnType<typeof run>>;
}> {
  const flags = await withLiveDigest(argv, async (dry) => {
    return (await live(dry, fake, now)).lines;
  });
  const lines: string[] = [];
  const outcome = await run({
    argv: ['--live', ...flags],
    env: { APP_ENV: 'production', STRIPE_SECRET_KEY: liveKey },
    workshopsDir,
    siteFile,
    now,
    createGateway: () => fake,
    out: (line) => lines.push(line),
  });
  return { lines, text: lines.join('\n'), outcome };
}

const digestOf = (lines: string[]) => {
  const found = lines.filter((l) => l.startsWith('plan digest: '));
  expect(found).toHaveLength(1);
  const hex = found[0]?.slice('plan digest: '.length) ?? '';
  expect(hex).toMatch(/^[0-9a-f]{64}$/);
  return hex;
};

function withCopy(fake = new FakeStripe(LIVE_ACCOUNT)) {
  fake.state.products.set('prod_copy', {
    id: 'prod_copy',
    name: COPY_NAME,
    active: true,
  });
  fake.state.products.set('prod_hers', {
    id: 'prod_hers',
    name: 'Her own class',
    active: true,
  });
  return fake;
}

const snapshot = (fake: FakeStripe) =>
  JSON.stringify({
    products: [...fake.state.products],
    prices: [...fake.state.prices],
    links: [...fake.state.links],
    promos: [...fake.state.promos],
    coupons: [...fake.state.coupons],
  });

describe('--archive-strays without --apply is a dry run', () => {
  it('lists what it would archive and what it leaves alone, and writes nothing', async () => {
    const fake = withCopy();
    const before = snapshot(fake);
    const { text, outcome } = await live(['--archive-strays'], fake);
    expect(text).toContain('will archive: prod_copy product');
    expect(text).toContain('left alone: prod_hers product');
    expect(text).not.toContain('archived: ');
    expect(outcome.writeCalls).toBe(0);
    expect(fake.writeCalls).toBe(0);
    expect(snapshot(fake)).toBe(before);
  });

  it('still refuses --recreate without --apply, before any gateway exists', async () => {
    const fake = withCopy();
    await expect(live(['--recreate'], fake)).rejects.toThrow(
      '--recreate only works with --apply',
    );
    expect(fake.calls).toEqual([]);
  });
});

describe('the plan digest', () => {
  it('is printed once by a dry run and by nothing else', async () => {
    const fake = withCopy();
    const dry = await live(['--archive-strays'], fake);
    digestOf(dry.lines);
    const applied = await live(['--apply', '--archive-strays'], fake);
    expect(applied.text).not.toContain('plan digest');
    const checked = await live(['--check'], fake);
    expect(checked.text).not.toContain('plan digest');
  });

  it('is the same for the same state, run after run', async () => {
    const first = digestOf(
      (await live(['--archive-strays'], withCopy())).lines,
    );
    const second = digestOf(
      (await live(['--archive-strays'], withCopy())).lines,
    );
    expect(second).toBe(first);
  });

  it('changes when a copy appears, when a write drops out and when a stray goes', async () => {
    const plain = digestOf(
      (await live(['--archive-strays'], new FakeStripe(LIVE_ACCOUNT))).lines,
    );
    const copy = digestOf((await live(['--archive-strays'], withCopy())).lines);
    expect(copy).not.toBe(plain);
    const synced = withCopy();
    await live(['--apply'], synced);
    const afterSync = digestOf(
      (await live(['--archive-strays'], synced)).lines,
    );
    expect(afterSync).not.toBe(copy);
    expect(afterSync).not.toBe(plain);
  });

  it('does not change with the account checks', async () => {
    const fake = withCopy();
    const { lines } = await live(['--archive-strays'], fake);
    expect(
      lines.filter((l) =>
        /^(account id|charges enabled|payouts enabled|business name|bank on file):/.test(
          l,
        ),
      ),
    ).toHaveLength(5);
    const other = withCopy();
    other.accountChecksState = {
      ...other.accountChecksState,
      businessName: 'Another Studio',
      bankOnFile: false,
      chargesEnabled: false,
    };
    const changed = await live(['--archive-strays'], other);
    expect(digestOf(changed.lines)).toBe(digestOf(lines));
  });

  it('does not change when something left alone changes', async () => {
    const a = withCopy();
    const b = withCopy();
    b.state.products.set('prod_other', {
      id: 'prod_other',
      name: 'Another thing of hers',
      active: true,
    });
    const first = digestOf((await live(['--archive-strays'], a)).lines);
    const second = digestOf((await live(['--archive-strays'], b)).lines);
    expect(second).toBe(first);
  });
});

describe('--expect-digest ties the apply to the plan that was read', () => {
  const APPLY = ['--apply', '--archive-strays'];

  async function planned(fake: FakeStripe) {
    return digestOf((await live(['--archive-strays'], fake)).lines);
  }

  it('applies when the state is the one the dry run read', async () => {
    const fake = withCopy();
    const digest = await planned(fake);
    const { text, outcome } = await live(
      [...APPLY, '--expect-digest', digest],
      fake,
    );
    expect(outcome.writeCalls).toBeGreaterThan(0);
    expect(text).toContain('archived: prod_copy product');
  });

  it('refuses with zero writes when the early-bird deadline passed between the dry run and the apply', async () => {
    const fake = new FakeStripe(LIVE_ACCOUNT);
    const digest = await planned(fake);
    const before = snapshot(fake);
    await expect(
      live([...APPLY, '--expect-digest', digest], fake, AFTER),
    ).rejects.toThrow(
      `refused: the plan changed since the plan job (expected ${digest}, now `,
    );
    expect(fake.writeCalls).toBe(0);
    expect(snapshot(fake)).toBe(before);
  });

  it('refuses with zero writes when Stripe changed after the dry run', async () => {
    const fake = new FakeStripe(LIVE_ACCOUNT);
    const digest = await planned(fake);
    withCopy(fake);
    const before = snapshot(fake);
    await expect(
      live([...APPLY, '--expect-digest', digest], fake),
    ).rejects.toThrow('Nothing was written.');
    expect(fake.writeCalls).toBe(0);
    expect(snapshot(fake)).toBe(before);
  });

  it('refuses a malformed digest before any gateway exists', async () => {
    const fake = withCopy();
    for (const bad of ['abc', 'A'.repeat(64), `${'a'.repeat(63)}g`, '']) {
      await expect(
        live([...APPLY, '--expect-digest', bad], fake),
      ).rejects.toThrow('--expect-digest needs 64 lower-case hex');
    }
    await expect(live([...APPLY, '--expect-digest'], fake)).rejects.toThrow(
      '--expect-digest needs a value',
    );
    expect(fake.calls).toEqual([]);
  });

  it('refuses the --expect-digest=<hex> spelling and an empty value, with no gateway made', async () => {
    const fake = withCopy();
    await expect(
      live([...APPLY, `--expect-digest=${'a'.repeat(64)}`], fake),
    ).rejects.toThrow('unknown flag --expect-digest=');
    await expect(live([...APPLY, '--expect-digest', ''], fake)).rejects.toThrow(
      '--expect-digest needs 64 lower-case hex',
    );
    expect(fake.calls).toEqual([]);
  });

  it('is refused without --apply, before any gateway exists', async () => {
    const fake = withCopy();
    await expect(
      live(['--expect-digest', 'a'.repeat(64)], fake),
    ).rejects.toThrow('--expect-digest only works with --apply');
    expect(fake.calls).toEqual([]);
  });
});
