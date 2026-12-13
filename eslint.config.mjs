import path from 'node:path';
import { defineConfig } from 'eslint/config';
import { loadRegistry } from './scripts/lib/registry.mjs';

/**
 * @param {unknown} block
 * @returns {void}
 */
function checkBlock(block) {
  const parts = Array.isArray(block) ? block : [block];
  const bad = parts.some(
    (part) => typeof part !== 'object' || part === null || Array.isArray(part),
  );
  if (parts.length === 0 || bad) {
    throw new Error('a block must be a config object or an array of them');
  }
}

const blocks = await loadRegistry(
  path.join(import.meta.dirname, 'eslint', 'blocks'),
  { label: 'lint block', check: checkBlock },
);

export default defineConfig(blocks.flat());
