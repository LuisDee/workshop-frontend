import { spawnSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { shardFromEnv } from './lib/flake.mjs';

/**
 * @param {{ index: number, total: number } | null} shard
 * @returns {string[][]}
 */
export function testCommands(shard) {
  if (shard === null) {
    return [
      ['npm', 'run', 'test:unit'],
      ['npm', 'run', 'test:e2e'],
    ];
  }
  const slice = `--shard=${String(shard.index)}/${String(shard.total)}`;
  return [
    ['npx', 'vitest', 'run', slice],
    ['node', 'scripts/heavy.mjs', 'playwright', 'test', slice],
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
    const code = result.status ?? 1;
    if (code !== 0) process.exit(code);
  }
}
