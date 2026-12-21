import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { shardFromEnv } from './lib/flake.mjs';

/**
 * @param {{ index: number, total: number } | null} shard
 * @returns {string[][]}
 */
export function testCommands(shard) {
  const slice =
    shard === null
      ? []
      : ['--', `--shard=${String(shard.index)}/${String(shard.total)}`];
  return [
    ['npm', 'run', 'test:unit', ...slice],
    ['npm', 'run', 'test:e2e', ...slice],
  ];
}

const { GATE_SHARD } = process.env;
const entry = process.argv[1];
if (
  entry !== undefined &&
  path.resolve(entry) === fileURLToPath(import.meta.url)
) {
  for (const [command, ...args] of testCommands(shardFromEnv(GATE_SHARD))) {
    const result = spawnSync(command ?? '', args, { stdio: 'inherit' });
    if (result.error) {
      process.stderr.write(`${result.error.message}\n`);
      process.exit(127);
    }
    if (result.signal) process.exit(128 + os.constants.signals[result.signal]);
    if (result.status !== 0) process.exit(result.status ?? 1);
  }
}
