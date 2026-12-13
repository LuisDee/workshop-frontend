import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { makeCopy, removeCopy } from '../../scripts/lib/scratch-copy.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const nodeBin = path.dirname(process.execPath);

const SYNC_TIMEOUT = 30_000;

let parent = '';
let dir = '';
beforeAll(async () => {
  ({ parent, dir } = await makeCopy(root, 'image-sync-'));
});
afterAll(async () => {
  await removeCopy(parent);
});

function sync(file: string, body: object) {
  writeFileSync(
    path.join(dir, 'src/content/images', file),
    JSON.stringify(body),
  );
  const result = spawnSync('npx', ['astro', 'sync'], {
    cwd: dir,
    encoding: 'utf8',
    env: { PATH: `${nodeBin}:/usr/bin:/bin`, HOME: homedir(), OFFLINE: 'true' },
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

test(
  'an image content file with no alt fails the build and names the file and the field',
  () => {
    const run = sync('no-alt.json', { src: './placeholder-studio.jpg' });
    expect(run.status).not.toBe(0);
    expect(run.output).toContain('no-alt.json');
    expect(run.output).toContain(
      'alt: write a description, or set decorative: true',
    );
  },
  SYNC_TIMEOUT,
);

test(
  'alt equal to the file name fails the build',
  () => {
    const run = sync('no-alt.json', {
      src: './placeholder-studio.jpg',
      alt: 'placeholder-studio',
    });
    expect(run.status).not.toBe(0);
    expect(run.output).toContain('not its file name');
  },
  SYNC_TIMEOUT,
);

test(
  'decorative: true is accepted without alt',
  () => {
    const run = sync('no-alt.json', {
      src: './placeholder-studio.jpg',
      decorative: true,
    });
    expect(run.status).toBe(0);
  },
  SYNC_TIMEOUT,
);
