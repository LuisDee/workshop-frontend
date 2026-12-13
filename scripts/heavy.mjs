import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { acquireSlot, DEFAULT_POLL_MS, parsePorts } from './lib/slots.mjs';

const [command, ...args] = process.argv.slice(2);
if (!command) {
  process.stderr.write('usage: node scripts/heavy.mjs <command> [args...]\n');
  process.exit(2);
}

/**
 * @param {Record<string, string | undefined>} env
 * @returns {Promise<number>}
 */
function run(env) {
  return new Promise((resolve) => {
    const child = spawn(command ?? '', args, { stdio: 'inherit', env });
    for (const signal of /** @type {const} */ ([
      'SIGINT',
      'SIGTERM',
      'SIGHUP',
    ])) {
      process.on(signal, () => {
        child.kill(signal);
      });
    }
    child.on('error', (error) => {
      process.stderr.write(`${error.message}\n`);
      resolve(127);
    });
    child.on('exit', (code, signal) => {
      resolve(signal ? 128 + os.constants.signals[signal] : (code ?? 1));
    });
  });
}

const { CI, HEAVY_SLOT_HELD, HEAVY_SLOT_PORTS, HEAVY_SLOT_POLL_MS } =
  process.env;

if (CI || HEAVY_SLOT_HELD) {
  process.exit(await run(process.env));
}

const slot = await acquireSlot({
  ports: parsePorts(HEAVY_SLOT_PORTS),
  pollMs: Number(HEAVY_SLOT_POLL_MS) || DEFAULT_POLL_MS,
  info: {
    pid: process.pid,
    script: process.env.npm_lifecycle_event ?? path.basename(command),
    cwd: process.cwd(),
  },
  onWait: (holder) => {
    process.stderr.write(
      `waiting for a heavy-run slot, held by pid ${String(holder.pid ?? 'unknown')} (${holder.script ?? 'unknown'}) in ${holder.cwd ?? 'unknown'}\n`,
    );
  },
});
const code = await run({ ...process.env, HEAVY_SLOT_HELD: '1' });
await slot.release();
process.exit(code);
