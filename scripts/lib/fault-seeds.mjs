import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Helpers the seeded faults in `scripts/faults/` share. */

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
);

/**
 * @param {string} body
 * @param {string} [imports]
 */
export const pw = (
  body,
  imports = "import { test, expect } from './fixtures';",
) => `${imports}\n\n${body}\n`;

/**
 * @param {string} body
 * @param {string} [imports]
 */
export const vt = (body, imports = "import { expect, test } from 'vitest';") =>
  `${imports}\n\n${body}\n`;

/** @param {string} steps */
export const pwTest = (steps) =>
  pw(`test('seeded', async ({ page }) => {\n${steps}\n});`);

/** @param {string} extra */
export const pwPage = (extra) =>
  pwTest(
    `  await page.goto('/');\n${extra}\n  await expect(page).toHaveTitle('Workshop');`,
  );

/** @param {string} steps */
export const vtTest = (steps) => vt(`test('seeded', () => {\n${steps}\n});`);

/** @param {string} body */
export const propTest = (body) =>
  vt(
    `test.prop([fc.integer()])('seeded', (n) => {\n${body}\n});`,
    "import { fc, test } from '@fast-check/vitest';\nimport { expect } from 'vitest';",
  );

export const SEED_PHONE = { across: 390, down: 844 };

export const FACTS_DIR = 'src/content/workshops';
export const FACTS_FILE = readdirSync(path.join(root, FACTS_DIR)).find((name) =>
  name.endsWith('.json'),
);

/** @type {(text: string) => { price: number }} */
const parseFacts = JSON.parse;

/** The price in the workshop content file, so a seeded copy of it is never typed here. */
export const FACTS_PRICE = parseFacts(
  readFileSync(path.join(root, FACTS_DIR, FACTS_FILE ?? ''), 'utf8'),
).price;

export const CREDIT = 'Co-Authored-By: Claude <noreply@anthropic.com>';
export const FEATURES_DIR = '.claude/skills/verify-workshop/features/';

/** CI set, no commit range and no body: only the title is read. */
export const NO_PR = { PR_BASE_SHA: '', PR_HEAD_SHA: '', PR_BODY: '' };
