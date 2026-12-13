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

const lowerFirstReturn = lines(
  '  return [',
  '    ...changes.filter((c) => c.delta < 0),',
  '    ...changes.filter((c) => c.delta >= 0),',
  '  ].map((c) => c.action);',
);

const stalePriceLoop = lines(
  '  const keptIds = new Set(kept.values());',
  '  for (const stale of observed.activePrices) {',
  '    if (!keptIds.has(stale.id)) {',
  "      actions.push({ kind: 'deactivatePrice', price: stale });",
  '    }',
  '  }',
  '  return actions;',
);

const extrasLoop = lines(
  '    for (const link of extras) {',
  "      linkActions.push({ kind: 'deactivateLink', link });",
  '    }',
);

const transfer = lines(
  '      transferLookupKey: observed.keyHolders.some(',
  '        (p) => p.lookupKey === lookupKey,',
  '      ),',
);

const deadTier = '    if (spec === undefined || share[tier] === 0) {';

const updateDelta = '        return after - open(link, capacity);';

const pinCheck = lines(
  '  if (account.id !== pinned) {',
  '    throw new Error(',
  '      `the key belongs to ${account.id}, but ${environment} is pinned to ${String(pinned)}`,',
  '    );',
  '  }',
);

/** @type {Variant[]} */
export const VARIANTS = [
  {
    id: 'v1-open-before-close',
    file: 'stripe/plan.ts',
    find: lowerFirstReturn,
    replace: lines(
      '  return [',
      "    ...changes.filter((c) => c.action.kind !== 'deactivateLink'),",
      "    ...changes.filter((c) => c.action.kind === 'deactivateLink'),",
      '  ].map((c) => c.action);',
    ),
    model: 'P2a',
    breaks: ['P2a', 'P4'],
  },
  {
    id: 'v2-archive-price-first',
    file: 'stripe/plan.ts',
    find: stalePriceLoop,
    replace: lines(
      '  const keptIds = new Set(kept.values());',
      '  const stalePrices: Action[] = [];',
      '  for (const stale of observed.activePrices) {',
      "    if (!keptIds.has(stale.id)) stalePrices.push({ kind: 'deactivatePrice', price: stale });",
      '  }',
      '  return [...stalePrices, ...actions];',
    ),
    model: 'P2b',
    breaks: ['P2b'],
  },
  {
    id: 'v3-no-key-transfer',
    file: 'stripe/plan.ts',
    find: transfer,
    replace: '      transferLookupKey: false,',
    model: 'P1',
    breaks: ['P1'],
  },
  {
    id: 'v4-duplicates-kept',
    file: 'stripe/plan.ts',
    find: extrasLoop,
    replace: '',
    model: 'P1',
    breaks: ['P1', 'P4'],
  },
  {
    id: 'v5-no-pin-check',
    file: 'stripe/cli.ts',
    find: pinCheck,
    replace: '',
    model: 'P3',
    breaks: ['P3'],
  },
  {
    id: 'v6-raise-before-lower',
    file: 'stripe/plan.ts',
    find: updateDelta,
    replace: '        return 0;',
    model: 'P4',
    breaks: ['P4'],
  },
  {
    id: 'v7-early-left-open',
    file: 'stripe/plan.ts',
    find: deadTier,
    replace: lines(
      '    if (spec === undefined) {',
      '      continue;',
      '    }',
      '    if (share[tier] === 0) {',
    ),
    model: 'P5',
    breaks: ['P2b', 'P4', 'P5'],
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
