import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer, loadEnv } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = loadEnv('development', root, '');
const SETTLE_MS = 8000;
const NAVIGATION_MS = 25_000;
const FETCH_MS = 10_000;

/** @param {string[]} argv */
function parseArgs(argv) {
  /** @type {{ url: string | undefined; workshopsDir: string }} */
  const options = {
    url: env.CANARY_URL,
    workshopsDir: path.join(root, 'src/content/workshops'),
  };
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (value === undefined) throw new Error(`${String(flag)} needs a value`);
    if (flag === '--url') options.url = value;
    else if (flag === '--workshops-dir')
      options.workshopsDir = path.resolve(value);
    else throw new Error(`unknown flag ${String(flag)}`);
  }
  if (options.url === undefined || options.url === '') {
    throw new Error('no site address: set CANARY_URL or pass --url');
  }
  return { ...options, url: options.url };
}

const server = await createServer({
  root,
  appType: 'custom',
  server: { middlewareMode: true },
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true },
});
let failed = true;
try {
  /** @type {typeof import('../src/lib/workshop-files')} */
  const files = await server.ssrLoadModule('/src/lib/workshop-files.ts');
  /** @type {typeof import('../src/canary/canary')} */
  const canary = await server.ssrLoadModule('/src/canary/canary.ts');
  const options = parseArgs(process.argv.slice(2));
  const workshops = files.loadWorkshops(options.workshopsDir);
  const workshop = workshops[0];
  if (workshops.length !== 1 || workshop === undefined) {
    throw new Error(`expected one workshop, found ${String(workshops.length)}`);
  }

  /** @type {import('playwright').Browser | undefined} */
  let browser;
  try {
    const failures = await canary.runCanary({
      siteUrl: options.url,
      workshop,
      now: new Date(),
      fetch: async (url) => {
        const response = await fetch(url, {
          signal: AbortSignal.timeout(FETCH_MS),
          redirect: 'follow',
        });
        return { status: response.status, text: await response.text() };
      },
      readCheckout: async (href) => {
        browser ??= await chromium.launch();
        const context = await browser.newContext();
        try {
          const page = await context.newPage();
          const response = await page.goto(href, {
            waitUntil: 'domcontentloaded',
            timeout: NAVIGATION_MS,
          });
          await page.waitForTimeout(SETTLE_MS);
          return {
            status: response?.status() ?? 0,
            finalUrl: page.url(),
            bodyText: await page.innerText('body'),
          };
        } finally {
          await context.close();
        }
      },
    });
    for (const line of failures) console.log(`canary red: ${line}`);
    failed = failures.length > 0;
    if (!failed) console.log(`canary ok ${options.url}`);
  } finally {
    await browser?.close();
  }
} catch (error) {
  console.log(
    `canary failed: ${error instanceof Error ? error.message : String(error)}`,
  );
} finally {
  await server.close();
}
process.exitCode = failed ? 1 : 0;
