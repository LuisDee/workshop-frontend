import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { createServer, loadEnv } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = loadEnv('development', root, '');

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
  const outcome = await cli.run({
    argv: process.argv.slice(2),
    env,
    workshopsDir: path.join(root, 'src/content/workshops'),
    createGateway: (key) => real.createRealGateway(key),
    out: (line) => {
      console.log(line);
    },
  });
  drifted = outcome.drifted;
} catch (error) {
  failed = true;
  console.error(
    `${process.argv.includes('--check') ? 'stripe:verify' : 'stripe:sync'} failed: ${error instanceof Error ? error.message : String(error)}`,
  );
} finally {
  await server.close();
}
process.exitCode = failed ? 1 : drifted > 0 ? 2 : 0;
