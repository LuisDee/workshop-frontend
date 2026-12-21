import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { createServer, loadEnv } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = loadEnv('development', root, '');
const argv = process.argv.slice(2);
const storeFile =
  env.STRIPE_ENDPOINT_STORE_FILE === ''
    ? undefined
    : env.STRIPE_ENDPOINT_STORE_FILE;
// Only the gated go-live job may keep a signing secret in a plain file. On any
// other machine the secret goes to `pass`, so a stray setting refuses here.
if (storeFile !== undefined && env.GITHUB_ACTIONS !== 'true') {
  console.error(
    'stripe:endpoint refused: STRIPE_ENDPOINT_STORE_FILE is honoured only inside the GitHub go-live job. Unset it and the signing secret goes to pass.',
  );
  process.exit(1);
}

const server = await createServer({
  root,
  appType: 'custom',
  server: { middlewareMode: true },
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true },
});
let failed = false;
let drifted = 0;
try {
  /** @type {typeof import('../src/stripe/endpoint-cli')} */
  const cli = await server.ssrLoadModule('/src/stripe/endpoint-cli.ts');
  /** @type {typeof import('../src/stripe/real')} */
  const real = await server.ssrLoadModule('/src/stripe/real.ts');
  /** @type {typeof import('../src/stripe/webhook-endpoint')} */
  const endpoints = await server.ssrLoadModule(
    '/src/stripe/webhook-endpoint.ts',
  );
  /** @type {typeof import('../src/stripe/pass-store')} */
  const pass = await server.ssrLoadModule('/src/stripe/pass-store.ts');
  /** @type {typeof import('../src/stripe/file-store')} */
  const files = await server.ssrLoadModule('/src/stripe/file-store.ts');
  const outcome = await cli.runEndpoint({
    argv,
    env,
    siteFile: path.join(root, 'src/content/site.json'),
    createGateway: (key) => real.createRealGateway(key),
    createEndpointGateway: (key) =>
      endpoints.createRealEndpointGateway(key, real.createStripeClient(key)),
    // The gated go-live job names a private file, because a live key never
    // reaches a laptop and so never reaches `pass`. Everything else uses `pass`.
    ...(storeFile === undefined
      ? {
          store: pass.createPassStore(
            argv.includes('--live')
              ? pass.LIVE_SECRET_ENTRY
              : pass.SANDBOX_SECRET_ENTRY,
            undefined,
            env.PASSWORD_STORE_DIR,
          ),
        }
      : {
          store: files.createFileStore(storeFile),
          savedNote: () => [
            '  signing secret kept in this run only; the deploy step puts it on the Worker',
          ],
        }),
    out: (line) => {
      console.log(line);
    },
  });
  drifted = outcome.drifted;
} catch (error) {
  failed = true;
  console.error(
    `stripe:endpoint failed: ${error instanceof Error ? error.message : String(error)}`,
  );
} finally {
  await server.close();
}
process.exitCode = failed ? 1 : drifted > 0 ? 2 : 0;
