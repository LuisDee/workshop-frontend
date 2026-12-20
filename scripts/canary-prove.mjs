import { spawn } from 'node:child_process';
import {
  cpSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * @typedef {object} Workshop
 * @property {string} title
 * @property {number} price
 * @property {number} capacity
 * @property {{ price: number }} earlyBird
 */

/**
 * @typedef {object} CanaryRun
 * @property {number | null} status
 * @property {string} stdout
 * @property {string} stderr
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'src/content/workshops');
const file = readdirSync(dir).find((name) => name.endsWith('.json')) ?? '';
/** @type {unknown} */
const parsed = JSON.parse(readFileSync(path.join(dir, file)).toString());
const workshop = /** @type {Workshop} */ (parsed);

const ACTIVE = 'https://buy.stripe.com/test_6oU8wP06R8LNdFT5dE6c009';
const DEACTIVATED = 'https://buy.stripe.com/test_3cI4gzg5P4vxdFT8pQ6c002';

const wrongDir = mkdtempSync(path.join(os.tmpdir(), 'canary-wrong-'));
cpSync(dir, wrongDir, { recursive: true });
const changed = { ...workshop, price: workshop.price + 1000 };
changed.earlyBird = {
  ...workshop.earlyBird,
  price: workshop.earlyBird.price + 1000,
};
writeFileSync(path.join(wrongDir, file), JSON.stringify(changed));

const state = { href: ACTIVE, pageStatus: 200 };
const site = createServer((request, response) => {
  const url = request.url ?? '/';
  if (url === '/') {
    response.statusCode = state.pageStatus;
    response.end(
      `<html><body><a data-testid="buy-link" href="${state.href}">Buy</a></body></html>`,
    );
  } else if (url.startsWith('/api/availability/')) {
    response.setHeader('content-type', 'application/json');
    response.end(
      JSON.stringify({ kind: 'known', limit: workshop.capacity, count: 1 }),
    );
  } else if (url === '/api/record/status') {
    response.setHeader('content-type', 'application/json');
    response.end(
      JSON.stringify({
        state: 'ok',
        serverNow: 2,
        lastRunAt: 1,
        ageSeconds: 1,
        stripePlaces: 0,
        recordPlaces: 0,
        unhealed: 0,
        complete: true,
      }),
    );
  } else if (url === '/thanks/') {
    response.end(`<h1>Thank you</h1><p>${workshop.title}</p>`);
  } else {
    response.statusCode = 404;
    response.end('');
  }
});
await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve));
const address = `http://127.0.0.1:${String(site.address().port)}`;

const cases = [
  { name: 'green, real active link', href: ACTIVE, expect: 0 },
  { name: 'deactivated link', href: DEACTIVATED, expect: 1 },
  {
    name: 'wrong amount (content copy with price +1000)',
    href: ACTIVE,
    dir: wrongDir,
    expect: 1,
  },
  { name: 'page answers 500', href: ACTIVE, pageStatus: 500, expect: 1 },
];
let bad = 0;
for (const item of cases) {
  state.href = item.href;
  state.pageStatus = item.pageStatus ?? 200;
  const args = ['scripts/canary.mjs', '--url', address];
  if (item.dir !== undefined) args.push('--workshops-dir', item.dir);
  const started = Date.now();
  const run = await /** @type {Promise<CanaryRun>} */ (
    new Promise((resolve) => {
      const child = spawn('node', args, { cwd: root });
      let out = '';
      child.stdout.on('data', (/** @type {Buffer} */ chunk) => {
        out += chunk.toString();
      });
      child.stderr.on('data', (/** @type {Buffer} */ chunk) => {
        out += chunk.toString();
      });
      child.on('close', (status) => {
        resolve({ status, stdout: out, stderr: '' });
      });
    })
  );
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  const ok = run.status === item.expect;
  if (!ok) bad += 1;
  console.log(
    `== ${item.name}: exit ${String(run.status)} (expected ${String(item.expect)}) ${ok ? 'PASS' : 'FAIL'} in ${seconds}s`,
  );
  console.log(run.stdout.trim() + run.stderr.trim());
}
site.close();
console.log(
  bad === 0
    ? 'all cases behaved as expected'
    : `${String(bad)} cases misbehaved`,
);
process.exitCode = bad === 0 ? 0 : 1;
