import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  blockNetwork,
  d1Ledger,
  harness,
  openDatabase,
  sessionEvent,
  type TestDatabase,
} from './support/record';
import { readerOver, run, scratch } from './support/attendees';

describe('where the attendee CSV may go', () => {
  let database: TestDatabase;
  beforeAll(async () => {
    blockNetwork();
    database = await openDatabase();
  }, 60_000);
  afterAll(async () => {
    await database.dispose();
  });
  beforeEach(async () => {
    await database.reset();
    const h = harness(d1Ledger(database));
    await h.deliver(
      sessionEvent({ sessionId: 'cs_paid', name: 'Test Dancer' }),
    );
  });

  const dirs = () => {
    const d = scratch();
    mkdirSync(d.repoRoot, { recursive: true });
    mkdirSync(d.homeDir, { recursive: true });
    mkdirSync(d.outside, { recursive: true });
    return d;
  };
  const csvTo = (argv: string[], d: ReturnType<typeof scratch>) =>
    run(['--csv', ...argv], {
      reader: readerOver(database),
      repoRoot: d.repoRoot,
      homeDir: d.homeDir,
    });

  it('defaults to Downloads in the home folder, outside the repo', async () => {
    const d = dirs();
    const { code, files } = await csvTo([], d);
    expect(code).toBe(0);
    expect([...files.keys()]).toEqual([
      path.join(
        d.homeDir,
        'Downloads',
        'attendees-test-workshop-2026-12-19T1200.csv',
      ),
    ]);
  });

  it('accepts a path outside the repo', async () => {
    const d = dirs();
    const target = path.join(d.outside, 'list.csv');
    const { code, files } = await csvTo([target], d);
    expect(code).toBe(0);
    expect([...files.keys()]).toEqual([target]);
  });

  it('accepts a path outside the repo whose folders do not exist yet', async () => {
    const d = dirs();
    const target = path.join(d.outside, 'new', 'deeper', 'list.csv');
    expect((await csvTo([target], d)).code).toBe(0);
  });

  it('refuses a path inside the repo, with exit 2 and no file', async () => {
    const d = dirs();
    const { code, files, err, out } = await csvTo(
      [path.join(d.repoRoot, 'list.csv')],
      d,
    );
    expect(code).toBe(2);
    expect(files.size).toBe(0);
    expect(err).toMatch(/Refused: that file is in a git checkout/);
    expect(out).not.toContain('Test Dancer');
  });

  it.each([
    ['a relative path', 'list.csv'],
    ['a folder that does not exist yet', 'a/b/c/list.csv'],
    ['a dot-dot route that comes back in', '../repo/list.csv'],
    ['a dot-dot route inside the repo', 'sub/../list.csv'],
  ])('refuses %s', async (_name, argument) => {
    const d = dirs();
    const { code, files } = await csvTo([argument], d);
    expect(code).toBe(2);
    expect(files.size).toBe(0);
  });

  it('refuses a dot-dot route through an absolute path', async () => {
    const d = dirs();
    const route = path.join(d.outside, '..', 'repo', 'list.csv');
    expect((await csvTo([route], d)).code).toBe(2);
  });

  it('refuses a symlinked folder that leads into the repo', async () => {
    const d = dirs();
    symlinkSync(d.repoRoot, path.join(d.outside, 'link'));
    const { code, files } = await csvTo(
      [path.join(d.outside, 'link', 'list.csv')],
      d,
    );
    expect(code).toBe(2);
    expect(files.size).toBe(0);
  });

  it('refuses a symlinked file that leads into the repo', async () => {
    const d = dirs();
    writeFileSync(path.join(d.repoRoot, 'inner.csv'), '');
    symlinkSync(
      path.join(d.repoRoot, 'inner.csv'),
      path.join(d.outside, 'file.csv'),
    );
    expect((await csvTo([path.join(d.outside, 'file.csv')], d)).code).toBe(2);
  });

  it('refuses a missing folder reached through a symlink into the repo', async () => {
    const d = dirs();
    symlinkSync(d.repoRoot, path.join(d.outside, 'link'));
    const target = path.join(d.outside, 'link', 'not', 'yet', 'list.csv');
    expect((await csvTo([target], d)).code).toBe(2);
  });

  it('refuses a file whose name starts with two dots inside the repo', async () => {
    const d = dirs();
    const { code, files } = await csvTo(['..list.csv'], d);
    expect(code).toBe(2);
    expect(files.size).toBe(0);
  });

  it('refuses a symlink whose target does not exist yet', async () => {
    const d = dirs();
    symlinkSync(
      path.join(d.repoRoot, 'leak.csv'),
      path.join(d.outside, 'list.csv'),
    );
    const { code, files } = await csvTo([path.join(d.outside, 'list.csv')], d);
    expect(code).toBe(2);
    expect(files.size).toBe(0);
  });

  it('refuses a folder inside another checkout of any git repository', async () => {
    const d = dirs();
    mkdirSync(path.join(d.outside, 'other', '.git'), { recursive: true });
    const { code, files } = await csvTo(
      [path.join(d.outside, 'other', 'list.csv')],
      d,
    );
    expect(code).toBe(2);
    expect(files.size).toBe(0);
  });

  it('refuses the repository root itself', async () => {
    const d = dirs();
    expect((await csvTo([d.repoRoot], d)).code).toBe(2);
  });

  it('refuses before it reads the record', async () => {
    const d = dirs();
    let reads = 0;
    const { code } = await run(['--csv', path.join(d.repoRoot, 'x.csv')], {
      reader: {
        selectRows: () => {
          reads += 1;
          return Promise.resolve([]);
        },
      },
      repoRoot: d.repoRoot,
      homeDir: d.homeDir,
    });
    expect(code).toBe(2);
    expect(reads).toBe(0);
  });
});
