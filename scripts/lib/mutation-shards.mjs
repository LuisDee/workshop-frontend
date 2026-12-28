import { globSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/** How many nightly jobs share the mutation gate. */
export const MUTATION_SHARDS = 10;

/** @type {(text: string) => { mutate: string[] }} */
const parseConfig = JSON.parse;

/**
 * Every file the Stryker config mutates.
 * @param {string} root
 * @returns {string[]}
 */
export function mutatedFiles(root) {
  const { mutate } = parseConfig(
    readFileSync(path.join(root, 'stryker.config.json'), 'utf8'),
  );
  return [...new Set(globSync(mutate, { cwd: root }))]
    .map((file) => file.split(path.sep).join('/'))
    .sort();
}

/**
 * Deals the files out, largest first, each to the lightest shard so far. Whole
 * files only: the gate scores a file, so a file must not be split.
 *
 * @param {readonly { file: string; size: number }[]} files
 * @param {import('./flake.mjs').Shard} shard
 * @returns {string[]}
 */
export function mutationShard(files, { index, total }) {
  if (files.length < total) {
    throw new Error(
      `${String(files.length)} mutated files cannot fill ${String(total)} shards`,
    );
  }
  const shards = Array.from({ length: total }, () => ({
    size: 0,
    /** @type {string[]} */
    files: [],
  }));
  const largestFirst = [...files].sort(
    (a, b) => b.size - a.size || a.file.localeCompare(b.file),
  );
  for (const { file, size } of largestFirst) {
    const lightest = shards.reduce((best, next) =>
      next.size < best.size ? next : best,
    );
    lightest.files.push(file);
    lightest.size += size;
  }
  return (shards[index - 1]?.files ?? []).sort();
}

/**
 * @param {string} root
 * @param {import('./flake.mjs').Shard} shard
 * @returns {string[]}
 */
export function filesOfShard(root, shard) {
  return mutationShard(
    mutatedFiles(root).map((file) => ({
      file,
      size: statSync(path.join(root, file)).size,
    })),
    shard,
  );
}
