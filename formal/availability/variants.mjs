import {
  cpSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(here, '../..');
export const tmpRoot = path.join(repoRoot, '.formal-tmp');

/**
 * `model` is the one invariant TLC must report for the variant's cfg. `breaks`
 * lists the properties the patched real code must fail in the harness.
 * @typedef {{ id: string, file: string, find: string, replace: string, model: string, breaks: string[] }} Variant
 */

/** @param {string[]} parts */
const lines = (...parts) => parts.join('\n');

/** @type {Variant[]} */
export const VARIANTS = [
  {
    id: 'v1-failed-read-sold-out',
    file: 'lib/availability-line.ts',
    find: "  if (read?.places.kind !== 'known') return LIMITED;",
    replace: lines(
      "  if (read?.places.kind === 'unknown') return { kind: 'sold-out' };",
      "  if (read?.places.kind !== 'known') return LIMITED;",
    ),
    model: 'S1',
    breaks: ['S1'],
  },
  {
    id: 'v2-full-link-sold-out',
    file: 'availability/read.ts',
    find: '    count += link.count;',
    replace: lines(
      '    count += link.count;',
      '    if (link.limit !== null && link.count >= link.limit) {',
      '      count = Math.max(count, capacity);',
      '    }',
    ),
    model: 'S1',
    breaks: ['S1'],
  },
  {
    id: 'v3-stale-read-shown',
    file: 'lib/availability-line.ts',
    find: '  if (Number.isNaN(readAge) || readAge < -SKEW_MS || readAge > FRESH_MS) {',
    replace: '  if (Number.isNaN(readAge) || readAge < -SKEW_MS) {',
    model: 'S2',
    breaks: ['S2'],
  },
  {
    id: 'v4-malformed-read-as-zero',
    file: 'availability/read.ts',
    find: lines(
      '    if (!Number.isSafeInteger(link.count) || link.count < 0) {',
      "      throw new Unknown('malformed');",
      '    }',
    ),
    replace: lines(
      '    if (!Number.isSafeInteger(link.count) || link.count < 0) {',
      '      continue;',
      '    }',
    ),
    model: 'S2',
    breaks: ['S2'],
  },
  {
    id: 'v5-no-valid-through',
    file: 'lib/seo.ts',
    find: lines(
      "      ...(quote.tier === 'early' && {",
      '        validThrough: isoWithOffset(quote.deadline),',
      '      }),',
    ),
    replace: '',
    model: 'S3',
    breaks: ['S3'],
  },
  {
    id: 'v6-quote-flipped',
    file: 'lib/price.ts',
    find: 'now.getTime() <= earlyBird.deadline.epoch * 1000',
    replace: 'now.getTime() > earlyBird.deadline.epoch * 1000',
    model: 'S3',
    breaks: ['S3'],
  },
];

/**
 * @param {string} source
 * @param {{ find: string, replace: string }} patch
 * @param {string} label
 */
export function applyPatch(source, { find, replace }, label) {
  const first = source.indexOf(find);
  if (first === -1)
    throw new Error(`${label}: the text to replace is not in the file`);
  if (source.includes(find, first + 1)) {
    throw new Error(`${label}: the text to replace occurs more than once`);
  }
  return source.slice(0, first) + replace + source.slice(first + find.length);
}

/**
 * @param {Variant} variant
 * @param {string} [destination]
 */
export function makeVariantSrc(
  variant,
  destination = path.join(tmpRoot, variant.id),
) {
  rmSync(destination, { recursive: true, force: true });
  mkdirSync(destination, { recursive: true });
  cpSync(path.join(repoRoot, 'src'), destination, { recursive: true });
  const target = path.join(destination, variant.file);
  writeFileSync(
    target,
    applyPatch(readFileSync(target, 'utf8'), variant, variant.id),
  );
  return destination;
}

/** @param {string} destination */
export function removeVariantSrc(destination) {
  rmSync(destination, { recursive: true, force: true });
}
