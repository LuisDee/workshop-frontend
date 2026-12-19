import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { createServer, loadEnv } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = loadEnv('development', root, '');

const argv = process.argv.slice(2);
let workshopsDir = path.join(root, 'src/content/workshops');
const dirFlag = argv.indexOf('--workshops-dir');
if (dirFlag !== -1) {
  const value = argv[dirFlag + 1];
  if (value === undefined) {
    console.error('--workshops-dir needs a folder');
    process.exit(1);
  }
  workshopsDir = path.resolve(value);
  argv.splice(dirFlag, 2);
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
  /** @type {typeof import('../src/stripe/cli')} */
  const cli = await server.ssrLoadModule('/src/stripe/cli.ts');
  /** @type {typeof import('../src/stripe/real')} */
  const real = await server.ssrLoadModule('/src/stripe/real.ts');
  /** @type {typeof import('../src/stripe/webhook-endpoint')} */
  const endpoints = await server.ssrLoadModule(
    '/src/stripe/webhook-endpoint.ts',
  );
  /** @type {typeof import('../src/stripe/pass-sink')} */
  const pass = await server.ssrLoadModule('/src/stripe/pass-sink.ts');
  const outcome = await cli.run({
    argv,
    env,
    workshopsDir,
    siteFile: path.join(root, 'src/content/site.json'),
    createGateway: (key) => real.createRealGateway(key),
    endpoint: {
      createGateway: (key) =>
        endpoints.createRealEndpointGateway(key, real.createStripeClient(key)),
      sink: pass.createPassSink(
        argv.includes('--live')
          ? pass.LIVE_SECRET_ENTRY
          : pass.SANDBOX_SECRET_ENTRY,
        undefined,
        pass.entryExistsIn(env.PASSWORD_STORE_DIR),
      ),
    },
    out: (line) => {
      console.log(line);
    },
  });
  drifted = outcome.drifted;
} catch (error) {
  failed = true;
  console.error(
    `${argv.includes('--check') ? 'stripe:verify' : 'stripe:sync'} failed: ${error instanceof Error ? error.message : String(error)}`,
  );
} finally {
  await server.close();
}
process.exitCode = failed ? 1 : drifted > 0 ? 2 : 0;
