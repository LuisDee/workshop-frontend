// Task 8.6 evidence. Builds the page, serves it with the Worker, throws a script error
// and an availability failure in a real browser, then saves what the Worker printed.
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'evidence', '8.6');

const build = spawnSync('npm', ['run', 'build'], {
  cwd: root,
  stdio: 'inherit',
});
if (build.status !== 0) process.exit(build.status ?? 1);

const preview = spawn(
  'npx',
  ['astro', 'preview', '--port', '0', '--ignore-lock'],
  {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  },
);
let log = '';
/** @type {(url: string) => void} */
let announce;
/** @type {Promise<string>} */
const ready = new Promise((resolve) => {
  announce = resolve;
});
for (const stream of [preview.stdout, preview.stderr]) {
  stream.on('data', (chunk) => {
    log += String(chunk);
    const match = /Local\s+(http:\/\/localhost:\d+)/.exec(log);
    if (match?.[1]) announce(match[1]);
  });
}

try {
  const base = await ready;
  await mkdir(out, { recursive: true });
  const browser = await chromium.launch();
  const context = await browser.newContext({ ...devices['iPhone 17'] });
  const page = await context.newPage();
  await page.route('**/offline/availability/*', (route) =>
    route.fulfill({ status: 500, body: 'boom' }),
  );
  /** @type {number[]} */
  const posted = [];
  page.on('response', (response) => {
    if (response.url().endsWith('/api/client-error')) {
      posted.push(response.status());
    }
  });
  await page.goto(`${base}/?utm=private`);
  await page.evaluate(() => {
    queueMicrotask(() => {
      throw new Error('seeded script error ?token=secret');
    });
  });
  while (posted.length < 2) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await page.getByTestId('availability').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(out, 'page.png') });
  await browser.close();
  await new Promise((resolve) => setTimeout(resolve, 500));
  const lines = log.split('\n').filter((line) => line.includes('client-error'));
  const text = [
    'Task 8.6. Worker output from `astro preview` (workerd) while a browser seeded two failures.',
    `Server answers to the beacons: ${posted.map(String).join(', ')}`,
    'The page URL carried ?utm=private and the error text carried ?token=secret. Neither appears below.',
    '',
    ...lines,
    '',
  ].join('\n');
  await writeFile(path.join(out, 'worker-log.txt'), text);
  process.stdout.write(text);
  if (lines.length < 2 || /secret|utm|private/.test(lines.join('\n'))) {
    process.exitCode = 1;
  }
} finally {
  preview.kill();
}
