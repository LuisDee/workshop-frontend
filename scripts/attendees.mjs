import { chmodSync, writeFileSync } from 'node:fs';
import os from 'node:os';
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
let code = 1;
try {
  /** @type {typeof import('../src/record/attendees-cli')} */
  const cli = await server.ssrLoadModule('/src/record/attendees-cli.ts');
  /** @type {typeof import('../src/record/reader')} */
  const reader = await server.ssrLoadModule('/src/record/reader.ts');
  /** @type {typeof import('../src/lib/workshop-files')} */
  const files = await server.ssrLoadModule('/src/lib/workshop-files.ts');
  const workshops = files
    .loadWorkshops(path.join(root, 'src/content/workshops'))
    .map((workshop) => ({
      slug: workshop.slug,
      label: workshop.stripeLookupKey,
    }));
  code = await cli.runAttendees({
    argv: process.argv.slice(2),
    env,
    workshops,
    createReader: (config) => reader.createRestReader({ ...config, fetch }),
    out: (text) => {
      console.log(text);
    },
    err: (text) => {
      console.error(text);
    },
    writeFile: (file, data, mode) => {
      writeFileSync(file, data, { mode, flag: 'wx' });
      chmodSync(file, mode);
    },
    repoRoot: root,
    homeDir: os.homedir(),
    now: () => new Date(),
  });
} catch (error) {
  console.error(
    `attendees failed: ${error instanceof Error ? error.message : String(error)}`,
  );
} finally {
  await server.close();
}
process.exitCode = code;
