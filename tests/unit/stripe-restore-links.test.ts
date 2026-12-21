import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SyncFailed, sync as syncRun } from '../../src/stripe/apply';
import { run } from '../../src/stripe/cli';
import { desiredFrom } from '../../src/stripe/desired';
import { FakeStripe } from '../../src/stripe/fake';
import {
  activeLinkOf,
  activeLinks,
  AFTER,
  BEFORE,
  desired,
  linksOf,
  planFor,
  SITE,
  siteFileWith,
  stateOf,
  sync,
  workshopInput,
  workshopWith,
} from './stripe-support';

async function synced() {
  const fake = new FakeStripe();
  await sync(fake);
  return fake;
}

async function withWaiverOff() {
  const fake = await synced();
  const old = activeLinkOf(fake, 'early');
  old.termsRequired = false;
  return { fake, old };
}

async function failure(job: Promise<unknown>) {
  try {
    await job;
  } catch (error) {
    return error as Error;
  }
  throw new Error('expected the run to fail');
}

function swap(error: Error): SyncFailed {
  if (!(error instanceof SyncFailed)) throw error;
  return error;
}

describe('a link swap that fails half way', () => {
  it('puts the old link back, surfaces the error, and a rerun converges', async () => {
    const { fake, old } = await withWaiverOff();
    fake.failOn('createLink');
    const error = await failure(syncRun(fake, desired));
    expect(error).toBeInstanceOf(SyncFailed);
    expect(error.message).toBe('fake: createLink failed');
    expect(swap(error).restored).toEqual([old.id]);
    expect(swap(error).restoreFailures).toEqual([]);
    expect(activeLinkOf(fake, 'early').id).toBe(old.id);
    expect(activeLinks(fake)).toHaveLength(2);

    await syncRun(fake, desired);
    const now = activeLinkOf(fake, 'early');
    expect(now.id).not.toBe(old.id);
    expect(now.termsRequired).toBe(true);
    expect(linksOf(fake, 'early').find((l) => l.id === old.id)?.active).toBe(
      false,
    );
    expect(await planFor(fake, desired)).toEqual([]);
  });

  it('reports both errors when the restore fails too, and writes nothing else', async () => {
    const { fake, old } = await withWaiverOff();
    fake.failOn('createLink');
    fake.failOn('updateLink', 1);
    const writesBefore = fake.writeCalls;
    const error = await failure(syncRun(fake, desired));
    expect(error).toBeInstanceOf(SyncFailed);
    expect(error.message).toBe(
      `fake: createLink failed; could not restore ${old.id}: fake: updateLink failed`,
    );
    expect(swap(error).restored).toEqual([]);
    expect(swap(error).restoreFailures).toEqual([old.id]);
    expect(fake.writeCalls - writesBefore).toBe(1);
    expect(linksOf(fake, 'early').find((l) => l.id === old.id)?.active).toBe(
      false,
    );
  });

  it('still restores the other links when one restore fails', async () => {
    const fake = await synced();
    const early = activeLinkOf(fake, 'early');
    const standard = activeLinkOf(fake, 'standard');
    early.termsRequired = false;
    standard.termsRequired = false;
    fake.failOn('createLink');
    fake.failOn('updateLink', 2);
    const error = await failure(syncRun(fake, desired));
    const failed = swap(error);
    expect(failed.restored).toHaveLength(1);
    expect(failed.restoreFailures).toHaveLength(1);
    expect([...failed.restored, ...failed.restoreFailures].sort()).toEqual(
      [early.id, standard.id].sort(),
    );
  });

  it('does not reopen an old link whose replacement was already made', async () => {
    const fake = await synced();
    const early = activeLinkOf(fake, 'early');
    const standard = activeLinkOf(fake, 'standard');
    early.termsRequired = false;
    standard.termsRequired = false;
    fake.failOn('createLink', 1);
    const failed = swap(await failure(syncRun(fake, desired)));
    expect(failed.restored).toHaveLength(1);
    expect(activeLinks(fake)).toHaveLength(2);
    const live = activeLinks(fake).map((l) => l.id);
    expect(live).toContain(failed.restored[0]);
    expect(live.filter((id) => id === early.id || id === standard.id)).toEqual(
      failed.restored,
    );
  });

  it('does not reopen the old link when the create worked but its answer was lost', async () => {
    const { fake, old } = await withWaiverOff();
    const create = fake.createLink.bind(fake);
    fake.createLink = async (input) => {
      await create(input);
      throw new Error('timeout');
    };
    const error = await failure(syncRun(fake, desired));
    expect(error.message).toBe('timeout');
    expect(swap(error).restored).toEqual([]);
    expect(activeLinkOf(fake, 'early').id).not.toBe(old.id);
  });

  it('does not reopen a link that a finished sale closed', async () => {
    const fake = await synced();
    const cancelled = desiredFrom(
      workshopWith({ status: 'cancelled' }),
      SITE,
      BEFORE,
    );
    fake.failOn('setPriceActive');
    const error = await failure(syncRun(fake, cancelled));
    expect(error.message).toBe('fake: setPriceActive failed');
    expect(activeLinks(fake)).toEqual([]);
  });

  it('does the same writes and returns the same result when nothing fails', async () => {
    const a = await synced();
    const b = await synced();
    activeLinkOf(a, 'early').termsRequired = false;
    activeLinkOf(b, 'early').termsRequired = false;
    const done = await syncRun(a, desired);
    const reference = await syncRun(b, desired);
    expect(done.map((d) => d.action.kind)).toEqual(
      reference.map((d) => d.action.kind),
    );
    expect(a.calls).toEqual(b.calls);
    expect(stateOf(a)).toEqual(stateOf(b));
    expect(done.map((d) => d.action.kind)).toEqual([
      'deactivateLink',
      'createLink',
    ]);
  });

  it('does not restore the early link that the cut-off closed', async () => {
    const workshop = workshopWith({});
    const before = desiredFrom(workshop, SITE, BEFORE);
    const after = desiredFrom(workshop, SITE, AFTER);
    const fake = new FakeStripe();
    await syncRun(fake, before);
    const early = activeLinkOf(fake, 'early');
    fake.sell(early.id, 10);
    await syncRun(fake, before);
    fake.failOn('updateLink', 1);
    const error = await failure(syncRun(fake, after));
    expect(error).not.toBeInstanceOf(SyncFailed);
    expect(error.message).toBe('fake: updateLink failed');
    expect(linksOf(fake, 'early').every((l) => !l.active)).toBe(true);
  });
});

describe('stripe:sync run after a failed swap', () => {
  it('prints restored: <id> and still fails with the original message', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'workshops-'));
    writeFileSync(path.join(dir, 'one.json'), JSON.stringify(workshopInput));
    const fake = new FakeStripe();
    const lines: string[] = [];
    const go = () =>
      run({
        argv: ['--apply'],
        env: {
          STRIPE_SECRET_KEY: ['rk', 'test', 'SECRETSECRET1234567890'].join('_'),
        },
        workshopsDir: dir,
        siteFile: siteFileWith({
          sandboxUrl: 'https://sandbox.workers.example',
        }),
        now: BEFORE,
        createGateway: () => fake,
        out: (line) => lines.push(line),
      });
    await go();
    const old = activeLinkOf(fake, 'early');
    old.termsRequired = false;
    fake.failOn('createLink');
    const error = await failure(go());
    expect(error.message).toBe('fake: createLink failed');
    expect(lines.join('\n')).toContain(`restored: ${old.id}`);
    expect(activeLinkOf(fake, 'early').id).toBe(old.id);
  });
});
