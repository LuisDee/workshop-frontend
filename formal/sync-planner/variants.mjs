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
 * @typedef {{ id: string, file: string, find: string, replace: string, breaks: string }} Variant
 */

/** @param {string[]} parts */
const lines = (...parts) => parts.join('\n');

const supersededLoop = lines(
  '  for (const link of superseded.filter((l) => l.active)) {',
  "    actions.push({ kind: 'deactivateLink', link });",
  '  }',
);

const primaryBranch = lines(
  '  if (primary !== undefined) {',
  '    const changes = linkDrift(desired, primary);',
  '    if (Object.keys(changes).length > 0) {',
  "      actions.push({ kind: 'updateLink', id: primary.id, changes });",
  '    }',
  '  } else if (switchedOff !== undefined) {',
  '    actions.push({',
  "      kind: 'updateLink',",
  '      id: switchedOff.id,',
  '      changes: { ...linkDrift(desired, switchedOff), active: true },',
  '    });',
  '  } else if (current.length === 0) {',
  '    const carried = superseded.reduce((sum, l) => sum + l.count, 0);',
  '    const limit = want.limit - carried;',
  '    if (limit >= 1) {',
  '      actions.push({',
  "        kind: 'createLink',",
  '        priceId: kept?.id ?? null,',
  '        limit,',
  '        carried,',
  '        settings: {',
  '          redirectUrl: want.redirectUrl,',
  '          inactiveMessage: want.inactiveMessage,',
  '          allowPromotionCodes: want.allowPromotionCodes,',
  '          automaticTax: want.automaticTax,',
  '          termsRequired: want.termsRequired,',
  '          paymentMethodTypes: want.paymentMethodTypes,',
  '          metadata:',
  '            carried > 0',
  '              ? { ...want.metadata, [CARRIED_SALES_KEY]: String(carried) }',
  '              : want.metadata,',
  '        },',
  '      });',
  '    }',
  '  }',
);

const extrasLoop = lines(
  '  for (const link of extras) {',
  "    actions.push({ kind: 'deactivateLink', link });",
  '  }',
);

const stalePriceLoop = lines(
  '  for (const stale of observed.activePrices) {',
  "    if (stale !== kept) actions.push({ kind: 'deactivatePrice', price: stale });",
  '  }',
  '  return actions;',
);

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
    find: lines(supersededLoop, primaryBranch),
    replace: lines(primaryBranch, supersededLoop),
    breaks: 'P2a',
  },
  {
    id: 'v2-archive-price-first',
    file: 'stripe/plan.ts',
    find: stalePriceLoop,
    replace: lines(
      '  const stalePrices: Action[] = [];',
      '  for (const stale of observed.activePrices) {',
      "    if (stale !== kept) stalePrices.push({ kind: 'deactivatePrice', price: stale });",
      '  }',
      '  return [...stalePrices, ...actions];',
    ),
    breaks: 'P2b',
  },
  {
    id: 'v3-no-key-transfer',
    file: 'stripe/plan.ts',
    find: '      transferLookupKey: observed.priceHoldingKey !== undefined,',
    replace: '      transferLookupKey: false,',
    breaks: 'P1',
  },
  {
    id: 'v4-duplicates-kept',
    file: 'stripe/plan.ts',
    find: extrasLoop,
    replace: '',
    breaks: 'P1',
  },
  {
    id: 'v5-no-pin-check',
    file: 'stripe/cli.ts',
    find: pinCheck,
    replace: '',
    breaks: 'P3',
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
