import { readdirSync, readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { fanout, limiter } from './lib/fanout.mjs';
import {
  cleanupSync,
  exec,
  makeCopy,
  makeTemp,
  sweepStale,
} from './lib/scratch-copy.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const PREFIX = 'check-the-checks-';

/**
 * @typedef {{ file: string } & (
 *   | { content: string; edit?: undefined }
 *   | { content?: undefined; edit: { from: string; to: string } }
 * )} Change
 * @typedef {{ name: string; changes: Change[]; expect: string }} MutationFault
 */

const SEED_PHONE = { across: 390, down: 844 };

/** @type {MutationFault[]} */
const MUTATION_FAULTS = [
  {
    name: 'price tests lose their assertions',
    changes: [
      {
        file: 'tests/unit/price.test.ts',
        edit: {
          from: `    expect(formatPrice(minorUnits, code)).toBe(
      expectedPrice(minorUnits, symbol, decimals),
    );
`,
          to: '    void [minorUnits, code, symbol, decimals];\n',
        },
      },
      {
        file: 'tests/unit/price-at.test.ts',
        content:
          "import { test } from 'vitest';\n\ntest('asserts nothing', () => {});\n",
      },
    ],
    expect: 'src/lib/price.ts',
  },
  {
    name: 'schema tests lose their assertions',
    changes: [
      {
        file: 'tests/unit/content-schema.test.ts',
        content:
          "import { test } from 'vitest';\n\ntest('asserts nothing', () => {});\n",
      },
    ],
    expect: 'src/lib/content-schema.ts',
  },
];

/**
 * Seeds that must make one npm script fail. The script runs unseeded first and
 * has to pass, so a red result is the seed's doing. They run one after another.
 *
 * @typedef {{ name: string; file: string; edit: { from: string; to: string }; command: string }} CommandFault
 */

/** @type {CommandFault[]} */
const COMMAND_FAULTS = [
  {
    name: 'phone matrix loses the iPhone 17e row',
    file: 'scripts/phones.mjs',
    edit: { from: "'iPhone 17e', ", to: '' },
    command: 'test:unit -- tests/unit/phone-matrix.test.ts',
  },
  {
    name: 'fake checkout routes injected even when OFFLINE=false',
    file: 'src/payments/fake-checkout/integration.ts',
    edit: {
      from: 'if (!parseEnvironment(raw).offline) return;',
      to: 'void parseEnvironment(raw);',
    },
    command: 'test:unit -- tests/unit/fake-checkout-build.test.ts',
  },
  {
    name: 'images: a rendered image over its byte budget',
    file: 'scripts/images/budgets.mjs',
    edit: {
      from: 'gif: { budgetBytes: 150_000 }',
      to: 'gif: { budgetBytes: 1 }',
    },
    command: 'images:check -- --dir tests/fixtures/images',
  },
];

const IMAGE_ALT_FAULT = {
  name: 'images: a content image with no alt text',
  file: 'src/content/images/seeded-no-alt.json',
  content: '{ "src": "./placeholder-studio.jpg" }\n',
  says: 'alt: write a description, or set decorative: true',
};

const TYPE_FAULT = {
  name: 'type error in astro file',
  file: 'src/pages/seeded-type-error.astro',
  content:
    "---\nconst count: number = 'not a number';\n---\n\n<p>{count}</p>\n",
  code: 'ts(2322)',
};

const FORMAT_FAULT = {
  name: 'badly formatted astro file',
  file: 'src/pages/seeded-bad-format.astro',
  content: '---\n---\n<div    class="a"   >   <p>x</p></div>\n',
};

/**
 * Seeds that break one lint rule each. The stale directive has no rule id of
 * its own: ESLint reports ruleId null and a message that starts with
 * "Unused eslint-disable directive", which `ruleOf` names.
 *
 * @type {{ name: string; file: string; content: string; rules: string[]; append?: true }[]}
 */
const LINT_FAULTS = [
  {
    name: 'unused variable',
    file: 'scripts/seeded-unused-variable.mjs',
    content: 'const unused = 1;\n',
    rules: ['@typescript-eslint/no-unused-vars'],
  },
  {
    name: 'floating promise',
    file: 'src/seeded-floating-promise.ts',
    content: 'Promise.resolve(1);\n',
    rules: ['@typescript-eslint/no-floating-promises'],
  },
  {
    name: 'stale eslint-disable directive',
    file: 'src/seeded-stale-directive.ts',
    content:
      '// eslint-disable-next-line no-console\nexport const value = 1;\n',
    rules: ['unused-eslint-disable-directive'],
  },
  {
    name: 'process.env read outside the env boundary',
    file: 'src/seeded-env-read.ts',
    content: 'export const key = process.env.STRIPE_SECRET_KEY;\n',
    rules: ['no-restricted-syntax'],
  },
  {
    name: 'import.meta.env read outside the env boundary',
    file: 'src/seeded-import-meta-env.ts',
    content: 'export const mode = import.meta.env.MODE;\n',
    rules: [
      '@typescript-eslint/no-unsafe-assignment',
      '@typescript-eslint/no-unsafe-member-access',
      'no-restricted-syntax',
    ],
  },
  {
    name: 'computed import.meta["env"] read outside the env boundary',
    file: 'src/seeded-import-meta-computed-env.ts',
    content: "export const mode = import.meta['env'];\n",
    rules: [
      '@typescript-eslint/dot-notation',
      '@typescript-eslint/no-unsafe-assignment',
      'no-restricted-syntax',
    ],
  },
  ...['payments', 'booking'].flatMap((name) =>
    ['real', 'offline'].map((kind) => ({
      name: `${name} ${kind} implementation imported outside its module`,
      file: `src/seeded-${name}-${kind}-import.ts`,
      content: `export { ${kind}${name === 'payments' ? 'Payments' : 'Booking'} } from './${name}/${kind}';\n`,
      rules: ['no-restricted-imports'],
    })),
  ),
  {
    name: 'payments module imports a booking implementation',
    file: 'src/payments/seeded-cross-import.ts',
    content: "export { offlineBooking } from '../booking/offline';\n",
    rules: ['no-restricted-imports'],
  },
  {
    name: 'stripe variable read in the playwright config',
    file: 'playwright.config.ts',
    append: true,
    content: '\nexport const seededKey = process.env.STRIPE_SECRET_KEY;\n',
    rules: ['no-restricted-syntax'],
  },
  {
    name: 'app variable read in the check-the-checks script',
    file: 'scripts/check-the-checks.mjs',
    append: true,
    content: "\nexport const seededMode = process.env['APP_ENV'];\n",
    rules: ['@typescript-eslint/dot-notation', 'no-restricted-syntax'],
  },
  {
    name: 'stripe variable read in a test fixture',
    file: 'tests/e2e/fixtures.ts',
    append: true,
    content: '\nexport const seededKey = process.env.STRIPE_SECRET_KEY;\n',
    rules: ['no-restricted-syntax'],
  },
];

/**
 * @param {string} body
 * @param {string} [imports]
 */
const pw = (body, imports = "import { test, expect } from './fixtures';") =>
  `${imports}\n\n${body}\n`;
/**
 * @param {string} body
 * @param {string} [imports]
 */
const vt = (body, imports = "import { expect, test } from 'vitest';") =>
  `${imports}\n\n${body}\n`;

/** @param {string} steps */
const pwTest = (steps) =>
  pw(`test('seeded', async ({ page }) => {\n${steps}\n});`);
/** @param {string} extra */
const pwPage = (extra) =>
  pwTest(
    `  await page.goto('/');\n${extra}\n  await expect(page).toHaveTitle('Workshop');`,
  );
/** @param {string} steps */
const vtTest = (steps) => vt(`test('seeded', () => {\n${steps}\n});`);
/** @param {string} body */
const propTest = (body) =>
  vt(
    `test.prop([fc.integer()])('seeded', (n) => {\n${body}\n});`,
    "import { fc, test } from '@fast-check/vitest';\nimport { expect } from 'vitest';",
  );

/**
 * @typedef {{ name: string; file: string; rules: string[]; says?: string } & (
 *   | { content: string; edit?: undefined }
 *   | { content?: undefined; edit: { from: string; to: string } }
 * )} RuleFault
 */

const FACTS_DIR = 'src/content/workshops';
const FACTS_FILE = readdirSync(path.join(root, FACTS_DIR)).find((name) =>
  name.endsWith('.json'),
);
/** @type {(text: string) => { price: number }} */
const parseFacts = JSON.parse;
const FACTS_PRICE = parseFacts(
  readFileSync(path.join(root, FACTS_DIR, FACTS_FILE ?? ''), 'utf8'),
).price;

/** @type {RuleFault[]} */
const RULE_FAULTS = [
  {
    name: 'facts: price typed outside the content file',
    file: 'src/seeded-price.ts',
    content: `export const price = ${String(FACTS_PRICE)};\n`,
    rules: ['no-restricted-syntax'],
    says: `${FACTS_DIR}/${FACTS_FILE ?? ''}`,
  },
  {
    name: 'images: raw img outside ContentImage',
    file: 'src/pages/seeded-raw-img.astro',
    content: '---\n---\n\n<img src="/x.jpg" alt="x" />\n',
    rules: ['no-restricted-syntax'],
    says: 'ContentImage',
  },
  {
    name: 'facts: date typed outside the content file',
    file: 'src/seeded-date.ts',
    content: "export const date = '2027-01-23';\n",
    rules: ['no-restricted-syntax'],
    says: `${FACTS_DIR}/`,
  },
  {
    name: 'vitest: env read in a unit test',
    file: 'tests/unit/seeded-env-read.test.ts',
    content: vtTest('  expect(process.env.STRIPE_SECRET_KEY).toBe(undefined);'),
    rules: ['no-restricted-syntax'],
  },
  {
    name: 'playwright: test with no assertion',
    file: 'tests/e2e/seeded-no-assertion.spec.ts',
    content: pw(
      "test('seeded', async ({ page }) => {\n  await page.goto('/');\n});",
      "import { test } from './fixtures';",
    ),
    rules: ['playwright/expect-expect'],
  },
  {
    name: 'playwright: waitForTimeout',
    file: 'tests/e2e/seeded-wait-for-timeout.spec.ts',
    content: pwPage('  await page.waitForTimeout(500);'),
    rules: ['playwright/no-wait-for-timeout'],
  },
  {
    name: 'playwright: setTimeout sleep',
    file: 'tests/e2e/seeded-sleep.spec.ts',
    content: pwPage(
      '  await new Promise((resolve) => setTimeout(resolve, 500));',
    ),
    rules: ['no-restricted-syntax'],
  },
  {
    name: 'playwright: timers/promises sleep',
    file: 'tests/e2e/seeded-timers-import.spec.ts',
    content: pw(
      "test('seeded', async ({ page }) => {\n  await page.goto('/');\n  await setTimeout(500);\n  await expect(page).toHaveTitle('Workshop');\n});",
      "import { setTimeout } from 'node:timers/promises';\nimport { test, expect } from './fixtures';",
    ),
    rules: ['no-restricted-syntax'],
  },
  {
    name: 'playwright: .only',
    file: 'tests/e2e/seeded-only.spec.ts',
    content: pw(
      "test.only('seeded', async ({ page }) => {\n  await page.goto('/');\n  await expect(page).toHaveTitle('Workshop');\n});",
    ),
    rules: ['playwright/no-focused-test'],
  },
  {
    name: 'playwright: .skip without a reason',
    file: 'tests/e2e/seeded-skip.spec.ts',
    content: pw(
      "test.skip(true);\n\ntest('seeded', async ({ page }) => {\n  await page.goto('/');\n  await expect(page).toHaveTitle('Workshop');\n});",
    ),
    rules: ['playwright/require-annotation-reason'],
  },
  {
    name: 'playwright: unconditional .skip',
    file: 'tests/e2e/seeded-skip-test.spec.ts',
    content: pw(
      "test.skip('seeded', async ({ page }) => {\n  await page.goto('/');\n  await expect(page).toHaveTitle('Workshop');\n});",
    ),
    rules: ['playwright/no-skipped-test'],
  },
  {
    name: 'playwright: conditional around an assertion',
    file: 'tests/e2e/seeded-conditional.spec.ts',
    content: pwTest(
      "  await page.goto('/');\n  if (page.url() !== '') {\n    await expect(page).toHaveTitle('Workshop');\n  }",
    ),
    rules: [
      'playwright/no-conditional-expect',
      'playwright/no-conditional-in-test',
    ],
  },
  {
    name: 'playwright: toBeTruthy only',
    file: 'tests/e2e/seeded-truthy.spec.ts',
    content: pwTest(
      "  await page.goto('/');\n  expect(await page.title()).toBeTruthy();",
    ),
    rules: ['playwright/no-restricted-matchers'],
  },
  {
    name: 'playwright: toBeDefined only',
    file: 'tests/e2e/seeded-defined.spec.ts',
    content: pwTest(
      "  await page.goto('/');\n  expect(await page.title()).toBeDefined();",
    ),
    rules: ['playwright/no-restricted-matchers'],
  },
  {
    name: 'playwright: networkidle',
    file: 'tests/e2e/seeded-networkidle.spec.ts',
    content: pwTest(
      "  await page.goto('/', { waitUntil: 'networkidle' });\n  await expect(page).toHaveTitle('Workshop');",
    ),
    rules: ['playwright/no-networkidle'],
  },
  {
    name: 'playwright: force: true',
    file: 'tests/e2e/seeded-force.spec.ts',
    content: pwPage(
      "  await page.getByRole('link').first().click({ force: true });",
    ),
    rules: ['playwright/no-force-option', 'playwright/no-nth-methods'],
  },
  {
    name: 'playwright: CSS class locator',
    file: 'tests/e2e/seeded-css-class.spec.ts',
    content: pwTest(
      "  await page.goto('/');\n  await expect(page.locator('.title')).toHaveText('Workshop');",
    ),
    rules: ['playwright/no-raw-locators'],
  },
  {
    name: 'playwright: snapshot with no name',
    file: 'tests/e2e/seeded-unnamed-screenshot.spec.ts',
    content: pwTest(
      "  await page.goto('/');\n  await expect(page).toHaveScreenshot();",
    ),
    rules: ['no-restricted-syntax'],
  },
  {
    name: 'playwright: snapshot with options only',
    file: 'tests/e2e/seeded-unnamed-options-screenshot.spec.ts',
    content: pwTest(
      "  await page.goto('/');\n  await expect(page).toHaveScreenshot({ fullPage: true });",
    ),
    rules: ['no-restricted-syntax'],
  },
  {
    name: 'phone size: typed viewport in a test',
    file: 'tests/e2e/seeded-phone-viewport.spec.ts',
    content: pw(
      "test.use({ viewport: { width: 390, height: 844 } });\n\ntest('seeded', async ({ page }) => {\n  await page.goto('/');\n  await expect(page).toHaveTitle('Workshop');\n});",
    ),
    rules: ['no-restricted-syntax'],
  },
  {
    name: 'phone size: typed viewport in playwright.config.ts',
    file: 'playwright.config.ts',
    edit: {
      from: "{ name: 'sandbox', testDir: 'tests/sandbox' },",
      to: "{ name: 'sandbox', testDir: 'tests/sandbox' },\n    { name: 'typed', testDir: 'tests/e2e', use: { viewport: { width: 375, height: 667 } } },",
    },
    rules: ['no-restricted-syntax'],
  },
  {
    name: 'phone size: typed viewport in scripts',
    file: 'scripts/seeded-phone-viewport.mjs',
    content: 'export const size = { width: 390, height: 844 };\n',
    rules: ['no-restricted-syntax'],
  },
  {
    name: 'phone size: typed viewport in a skill script',
    file: '.claude/skills/verify-workshop/seeded-phone-viewport.mjs',
    content: 'export const size = { width: 390, height: 844 };\n',
    rules: ['no-restricted-syntax'],
  },
  {
    name: 'phone size: typed window-size argument in lab',
    file: 'lab/src/seeded-phone-size.js',
    content: `export const args = ['--window-size=${String(SEED_PHONE.across)},${String(SEED_PHONE.down)}'];\n`,
    rules: ['no-restricted-syntax'],
  },
  {
    name: 'vitest: test with no assertion',
    file: 'tests/unit/seeded-no-assertion.test.ts',
    content: vt(
      "test('seeded', () => {\n  Math.max(1, 2);\n});",
      "import { test } from 'vitest';",
    ),
    rules: ['vitest/expect-expect'],
  },
  {
    name: 'vitest: setTimeout sleep',
    file: 'tests/unit/seeded-sleep.test.ts',
    content: vt(
      "test('seeded', async () => {\n  await new Promise((resolve) => setTimeout(resolve, 50));\n  expect(1).toBe(1);\n});",
    ),
    rules: ['no-restricted-syntax'],
  },
  {
    name: 'vitest: timers/promises sleep',
    file: 'tests/unit/seeded-timers-import.test.ts',
    content: vt(
      "test('seeded', async () => {\n  await setTimeout(50);\n  expect(1).toBe(1);\n});",
      "import { setTimeout } from 'node:timers/promises';\nimport { expect, test } from 'vitest';",
    ),
    rules: ['no-restricted-syntax'],
  },
  {
    name: 'vitest: .only',
    file: 'tests/unit/seeded-only.test.ts',
    content: vt("test.only('seeded', () => {\n  expect(1).toBe(1);\n});"),
    rules: ['vitest/no-focused-tests'],
  },
  {
    name: 'vitest: .skip',
    file: 'tests/unit/seeded-skip.test.ts',
    content: vt("test.skip('seeded', () => {\n  expect(1).toBe(1);\n});"),
    rules: ['vitest/no-disabled-tests'],
  },
  {
    name: 'vitest: conditional around an assertion',
    file: 'tests/unit/seeded-conditional.test.ts',
    content: vtTest(
      '  const value = Math.random();\n  if (value > 0.5) {\n    expect(value).toBe(1);\n  }',
    ),
    rules: ['vitest/no-conditional-expect', 'vitest/no-conditional-in-test'],
  },
  {
    name: 'vitest: toBeTruthy only',
    file: 'tests/unit/seeded-truthy.test.ts',
    content: vtTest('  expect(1 + 1).toBeTruthy();'),
    rules: ['vitest/no-restricted-matchers'],
  },
  {
    name: 'vitest: toBeDefined only',
    file: 'tests/unit/seeded-defined.test.ts',
    content: vtTest('  expect(1 + 1).toBeDefined();'),
    rules: ['vitest/no-restricted-matchers'],
  },
  {
    name: 'vitest: snapshot with no name',
    file: 'tests/unit/seeded-unnamed-snapshot.test.ts',
    content: vtTest('  expect({ a: 1 }).toMatchSnapshot();'),
    rules: ['no-restricted-syntax', 'vitest/prefer-snapshot-hint'],
  },
  {
    name: 'test.prop: .only',
    file: 'tests/unit/seeded-prop-only.test.ts',
    content: vt(
      "test.prop.only([fc.integer()])('seeded', (n) => {\n  expect(n).toBe(n);\n});",
      "import { fc, test } from '@fast-check/vitest';\nimport { expect } from 'vitest';",
    ),
    rules: [
      '@typescript-eslint/no-unsafe-call',
      'no-restricted-syntax',
      'vitest/no-standalone-expect',
    ],
  },
  {
    name: 'test.prop: only.prop order',
    file: 'tests/unit/seeded-only-prop.test.ts',
    content: vt(
      "test.only.prop([fc.integer()])('seeded', (n) => {\n  expect(n).toBe(n);\n});",
      "import { fc, test } from '@fast-check/vitest';\nimport { expect } from 'vitest';",
    ),
    rules: ['no-restricted-syntax', 'vitest/no-standalone-expect'],
  },
  {
    name: 'test.prop: .skip',
    file: 'tests/unit/seeded-prop-skip.test.ts',
    content: vt(
      "test.prop.skip([fc.integer()])('seeded', (n) => {\n  expect(n).toBe(n);\n});",
      "import { fc, test } from '@fast-check/vitest';\nimport { expect } from 'vitest';",
    ),
    rules: [
      '@typescript-eslint/no-unsafe-call',
      'no-restricted-syntax',
      'vitest/no-standalone-expect',
    ],
  },
  {
    name: 'test.prop: .todo',
    file: 'tests/unit/seeded-prop-todo.test.ts',
    content: vt(
      "test.prop.todo([fc.integer()])('seeded', (n) => {\n  expect(n).toBe(n);\n});",
      "import { fc, test } from '@fast-check/vitest';\nimport { expect } from 'vitest';",
    ),
    rules: [
      '@typescript-eslint/no-unsafe-call',
      'no-restricted-syntax',
      'vitest/no-standalone-expect',
    ],
  },
  {
    name: 'test.prop: .fails',
    file: 'tests/unit/seeded-prop-fails.test.ts',
    content: vt(
      "test.prop.fails([fc.integer()])('seeded', (n) => {\n  expect(n).toBe(n);\n});",
      "import { fc, test } from '@fast-check/vitest';\nimport { expect } from 'vitest';",
    ),
    rules: [
      '@typescript-eslint/no-unsafe-call',
      'no-restricted-syntax',
      'vitest/no-standalone-expect',
    ],
  },
  {
    name: 'test.prop: conditional around an assertion',
    file: 'tests/unit/seeded-prop-conditional.test.ts',
    content: propTest('  if (n > 0) {\n    expect(n).toBeGreaterThan(0);\n  }'),
    rules: ['no-restricted-syntax'],
  },
  {
    name: 'test.prop: ternary around an assertion',
    file: 'tests/unit/seeded-prop-ternary.test.ts',
    content: propTest('  expect(n > 0 ? n : -n).toBeGreaterThanOrEqual(0);'),
    rules: ['no-restricted-syntax'],
  },
  {
    name: 'test.prop: logical operator around an assertion',
    file: 'tests/unit/seeded-prop-logical.test.ts',
    content: propTest('  expect(n > 0 && n < 5).toBe(true);'),
    rules: ['no-restricted-syntax'],
  },
  {
    name: 'test.prop: no assertion',
    file: 'tests/unit/seeded-prop-no-assertion.test.ts',
    content: vt(
      "test.prop([fc.integer()])('seeded', (n) => {\n  Math.abs(n);\n});",
      "import { fc, test } from '@fast-check/vitest';",
    ),
    rules: ['no-restricted-syntax'],
  },
  {
    name: 'test.prop: toBeTruthy only',
    file: 'tests/unit/seeded-prop-truthy.test.ts',
    content: propTest('  expect(n).toBeTruthy();'),
    rules: ['vitest/no-restricted-matchers'],
  },
];

/**
 * @param {string} dir
 * @param {string} file
 * @param {string} content
 * @param {boolean} [append] add to the file's existing text, so what it
 *   exports keeps working for the other seeded files
 */
async function seed(dir, file, content, append = false) {
  const target = path.join(dir, file);
  await mkdir(path.dirname(target), { recursive: true });
  const before = append ? await readFile(target, 'utf8') : '';
  await writeFile(target, before + content);
}

/** @param {string} dir @param {{ file: string; content?: string; edit?: { from: string; to: string } }} fault */
async function seedLint(dir, fault) {
  if (fault.edit === undefined) {
    return seed(dir, fault.file, fault.content ?? '', 'append' in fault);
  }
  const target = path.join(dir, fault.file);
  const original = await readFile(target, 'utf8');
  if (!original.includes(fault.edit.from)) {
    throw new Error(`edit target not found in ${fault.file}`);
  }
  await writeFile(target, original.replace(fault.edit.from, fault.edit.to));
}

const LINT_COMMAND = 'eslint --max-warnings 0 .';

/** @type {(text: string) => { scripts: Record<string, string | undefined> }} */
const parsePackage = JSON.parse;

/** @typedef {{ filePath: string; messages: { ruleId: string | null; message: string }[] }[]} EslintReport */

/** @type {(text: string) => EslintReport} */
const parseReport = JSON.parse;

/** @param {{ ruleId: string | null; message: string }} message */
function ruleOf({ ruleId, message }) {
  if (ruleId !== null) return ruleId;
  return message.startsWith('Unused eslint-disable directive')
    ? 'unused-eslint-disable-directive'
    : 'parse-error';
}

/**
 * @param {string} dir
 * @param {{ name: string; file: string; rules: string[]; says?: string }[]} faults
 */
async function lintRows(dir, faults) {
  const pkg = parsePackage(
    await readFile(path.join(dir, 'package.json'), 'utf8'),
  );
  const runsEslint = (pkg.scripts.lint ?? '').includes(LINT_COMMAND);
  const result = await exec(
    'npx',
    [
      'eslint',
      '--max-warnings',
      '0',
      '--format',
      'json',
      ...faults.map(({ file }) => file),
    ],
    dir,
  );
  /** @type {Map<string, Set<string>>} */
  const fired = new Map();
  /** @type {Map<string, string>} */
  const said = new Map();
  try {
    for (const { filePath, messages } of parseReport(result.stdout)) {
      const file = path.relative(dir, filePath);
      fired.set(file, new Set(messages.map(ruleOf)));
      said.set(file, messages.map(({ message }) => message).join('\n'));
    }
  } catch {
    return faults.map(({ name }) => ({
      name,
      ok: false,
      text: `eslint gave no report: ${result.output.slice(0, 300)}`,
    }));
  }
  return faults.map((fault) => {
    const names = [...(fired.get(fault.file) ?? [])].sort();
    const expected = [...fault.rules].sort();
    const ok =
      runsEslint &&
      names.join(',') === expected.join(',') &&
      (said.get(fault.file) ?? '').includes(fault.says ?? '');
    return {
      name: fault.name,
      ok,
      text: `eslint fired ${names.join(', ') || 'nothing'}${ok ? '' : `, expected ${expected.join(', ')}${fault.says === undefined ? '' : ` saying ${fault.says}`}`}${runsEslint ? '' : `, but npm run lint no longer runs ${LINT_COMMAND}`}`,
    };
  });
}

const CREDIT = 'Co-Authored-By: Claude <noreply@anthropic.com>';
const FEATURES_DIR = '.claude/skills/verify-workshop/features/';

/** CI set, no commit range and no body: only the title is read. */
const NO_PR = { PR_BASE_SHA: '', PR_HEAD_SHA: '', PR_BODY: '' };

/**
 * Cheap seeds for the credit and feature scripts: they run in the repo itself,
 * with no copy, because they read nothing but their own arguments and variables.
 *
 * @typedef {{ name: string; script: string; args: string[]; message?: string; env?: Record<string, string>; exit: number; says?: string }} ScriptCase
 * @type {ScriptCase[]}
 */
const SCRIPT_CASES = [
  {
    name: 'credit: a commit message crediting a model is refused',
    script: 'scripts/check-credit.mjs',
    args: ['--file'],
    message: `feat(page): add hero\n\n${CREDIT}\n`,
    exit: 1,
    says: CREDIT,
  },
  {
    name: 'credit: the same message without it passes',
    script: 'scripts/check-credit.mjs',
    args: ['--file'],
    message: 'feat(page): add hero\n',
    exit: 0,
  },
  {
    name: 'credit: a "Assisted-by" line naming a tool is refused',
    script: 'scripts/check-credit.mjs',
    args: ['--file'],
    message: `feat(page): add hero\n\nAssisted-by: Claude\n`,
    exit: 1,
    says: 'Assisted-by: Claude',
  },
  {
    name: 'credit: a "Signed-off-by" line naming a tool is refused',
    script: 'scripts/check-credit.mjs',
    args: ['--file'],
    message: `feat(page): add hero\n\nSigned-off-by: Claude Opus <noreply@anthropic.com>\n`,
    exit: 1,
    says: 'Signed-off-by: Claude Opus <noreply@anthropic.com>',
  },
  {
    name: 'credit: a "Generated by Codex" line naming a tool is refused',
    script: 'scripts/check-credit.mjs',
    args: ['--file'],
    message: `feat(page): add hero\n\nGenerated by Codex\n`,
    exit: 1,
    says: 'Generated by Codex',
  },
  {
    name: 'credit: a credit inside a pull request title is refused',
    script: 'scripts/check-credit.mjs',
    args: [],
    env: { ...NO_PR, PR_TITLE: `feat: x (${CREDIT.split(' <')[0] ?? ''})` },
    exit: 1,
    says: 'The pull request title',
  },
  {
    name: 'credit: the same pull request title without it passes',
    script: 'scripts/check-credit.mjs',
    args: [],
    env: { ...NO_PR, PR_TITLE: 'feat: x' },
    exit: 0,
  },
  {
    name: 'features: a page change with no feature file is refused',
    script: 'scripts/check-features.mjs',
    args: ['--changed', 'src/pages/index.astro'],
    exit: 1,
    says: FEATURES_DIR,
  },
  {
    name: 'features: the same change with a feature file passes',
    script: 'scripts/check-features.mjs',
    args: ['--changed', 'src/pages/index.astro', `${FEATURES_DIR}x.md`],
    exit: 0,
  },
];

/** @param {ScriptCase} fault */
async function scriptRow(fault) {
  const args = [fault.script, ...fault.args];
  if (fault.message !== undefined) {
    const parent = await makeTemp(PREFIX);
    const file = path.join(parent, 'message.txt');
    await writeFile(file, fault.message);
    args.push(file);
  }
  const result = await exec('node', args, root, fault.env);
  const ok =
    result.status === fault.exit && result.output.includes(fault.says ?? '');
  return {
    name: fault.name,
    ok,
    text: `${fault.script}  exit ${String(result.status)}, expected ${String(fault.exit)}${fault.says === undefined || ok ? '' : `, output lacks ${fault.says}`}`,
  };
}

/** Gates that must stay in scripts/gates.mjs, so CI and `npm run verify` keep running them. */
const REQUIRED_GATE_SCRIPTS = [
  'check:credit',
  'check:features',
  'check:checks:core',
  'check:checks:commands',
  'check:checks:mutants:1',
  'check:checks:mutants:2',
];

/** @type {(text: string) => { include: { script: string }[] }} */
const parseMatrix = JSON.parse;

async function gateRows() {
  const result = await exec('node', ['scripts/gates.mjs', 'matrix'], root);
  /** @type {string[]} */
  let scripts = [];
  try {
    scripts = parseMatrix(result.stdout).include.map(({ script }) => script);
  } catch {
    scripts = [];
  }
  return REQUIRED_GATE_SCRIPTS.map((script) => {
    const ok = scripts.includes(script);
    return {
      name: `gates: ${script} stays in the gate list`,
      ok,
      text: `scripts/gates.mjs matrix  ${ok ? `lists ${script}` : `does not list ${script}`}`,
    };
  });
}

/**
 * Runs the real commit-msg hook through lefthook, which passes the message
 * file as {1}: a credit must fail it and a clean message must pass it.
 *
 * @param {{ name: string; message: string; exit: number }} fault
 */
async function hookRow(fault) {
  const parent = await makeTemp(PREFIX);
  const file = path.join(parent, 'message.txt');
  await writeFile(file, fault.message);
  const result = await exec(
    'npx',
    ['lefthook', 'run', 'commit-msg', file],
    root,
  );
  const ok = (result.status === 0) === (fault.exit === 0);
  return {
    name: fault.name,
    ok,
    text: `lefthook run commit-msg  exit ${String(result.status)}, expected ${fault.exit === 0 ? '0' : 'non-zero'}`,
  };
}

const HOOK_CASES = [
  {
    name: 'hook: commit-msg refuses a commit message crediting a model',
    message: `feat(page): add hero\n\n${CREDIT}\n`,
    exit: 1,
  },
  {
    name: 'hook: commit-msg lets a clean commit message through',
    message: 'feat(page): add hero\n',
    exit: 0,
  },
];

async function sharedRows() {
  const { dir } = await makeCopy(root, PREFIX);
  const lintFaults = [...LINT_FAULTS, ...RULE_FAULTS];
  for (const fault of lintFaults) await seedLint(dir, fault);
  await seed(dir, FORMAT_FAULT.file, FORMAT_FAULT.content);
  await seed(dir, TYPE_FAULT.file, TYPE_FAULT.content);

  const [lint, format, types] = await Promise.all([
    lintRows(dir, lintFaults),
    exec('npx', ['prettier', '--check', FORMAT_FAULT.file], dir),
    exec('npm', ['run', 'typecheck'], dir),
  ]);

  const formatOk =
    format.status !== 0 && format.output.includes(FORMAT_FAULT.file);
  const typesOk =
    types.status !== 0 &&
    types.output.includes(TYPE_FAULT.file) &&
    types.output.toLowerCase().includes(TYPE_FAULT.code);
  return [
    ...lint.slice(0, LINT_FAULTS.length),
    {
      name: TYPE_FAULT.name,
      ok: typesOk,
      text: `npm run typecheck  exit ${String(types.status)}  ${typesOk ? `names ${TYPE_FAULT.file} ${TYPE_FAULT.code}` : `does not name ${TYPE_FAULT.file} ${TYPE_FAULT.code}`}`,
    },
    {
      name: FORMAT_FAULT.name,
      ok: formatOk,
      text: `prettier --check  exit ${String(format.status)}  ${formatOk ? `names ${FORMAT_FAULT.file}` : `does not name ${FORMAT_FAULT.file}`}`,
    },
    ...lint.slice(LINT_FAULTS.length),
  ];
}

/**
 * @param {MutationFault} fault
 */
async function mutationRow(fault) {
  const { dir } = await makeCopy(root, PREFIX);
  for (const change of fault.changes) {
    if (change.edit === undefined) {
      await seed(dir, change.file, change.content);
      continue;
    }
    const target = path.join(dir, change.file);
    const original = await readFile(target, 'utf8');
    if (!original.includes(change.edit.from)) {
      return { name: fault.name, ok: false, text: 'edit target not found' };
    }
    await writeFile(target, original.replace(change.edit.from, change.edit.to));
  }
  const seeded = await exec('npm', ['run', 'test:mutation'], dir);
  const failing = [
    ...seeded.output.matchAll(/^FAIL {2}(\S+) {2}mutation score/gm),
  ]
    .map((match) => match[1] ?? '')
    .sort();
  const ok = seeded.status !== 0 && failing.join(',') === fault.expect;
  return {
    name: fault.name,
    ok,
    text: `npm run test:mutation  exit ${String(seeded.status)}  FAIL ${failing.join(', ') || 'no file'}${ok ? '' : `, expected ${fault.expect}`}`,
  };
}

/** @param {CommandFault} fault */
async function commandRow(fault) {
  const { dir } = await makeCopy(root, PREFIX);
  const args = ['run', ...fault.command.split(' ')];
  const baseline = await exec('npm', args, dir);
  if (baseline.status !== 0) {
    return {
      name: fault.name,
      ok: false,
      text: `npm run ${fault.command}  exit ${String(baseline.status)}  baseline already fails`,
    };
  }
  const target = path.join(dir, fault.file);
  const original = await readFile(target, 'utf8');
  if (!original.includes(fault.edit.from)) {
    return { name: fault.name, ok: false, text: 'edit target not found' };
  }
  await writeFile(target, original.replace(fault.edit.from, fault.edit.to));
  const seeded = await exec('npm', args, dir);
  return {
    name: fault.name,
    ok: seeded.status !== 0,
    text: `npm run ${fault.command}  exit ${String(seeded.status)}`,
  };
}

/** @param {CommandFault[]} faults */
async function commandRows(faults) {
  /** @type {Awaited<ReturnType<typeof commandRow>>[]} */
  const rows = [];
  for (const fault of faults) rows.push(await commandRow(fault));
  return rows;
}

async function imageAltRow() {
  const fault = IMAGE_ALT_FAULT;
  const { dir } = await makeCopy(root, PREFIX);
  await seed(dir, fault.file, fault.content);
  const result = await exec('npx', ['astro', 'sync'], dir);
  const ok =
    result.status !== 0 &&
    result.output.includes(path.basename(fault.file)) &&
    result.output.includes(fault.says);
  return {
    name: fault.name,
    ok,
    text: `astro sync  exit ${String(result.status)}  ${ok ? `names ${fault.file} and its alt field` : `does not name ${fault.file} and its alt field: ${result.output.slice(-600)}`}`,
  };
}

const OFFLINE_NAME = 'e2e: outside request in offline mode';
const OUTSIDE_URL = 'https://outside.invalid/seeded.png';

async function offlineRow() {
  const { dir } = await makeCopy(root, PREFIX);
  const config = path.join(dir, 'astro.config.mjs');
  const csp = '"img-src \'self\' data:"';
  const original = await readFile(config, 'utf8');
  if (!original.includes(csp)) {
    return { name: OFFLINE_NAME, ok: false, text: 'csp line not found' };
  }
  await writeFile(
    config,
    original.replace(csp, `"img-src 'self' data: https://outside.invalid"`),
  );
  const page = path.join(dir, 'src/layouts/Layout.astro');
  const markup = await readFile(page, 'utf8');
  await writeFile(
    page,
    markup.replace(
      '<main id="main" tabindex="-1">',
      `<main id="main" tabindex="-1"><img src="${OUTSIDE_URL}" alt="" />`,
    ),
  );
  const result = await exec(
    'npx',
    [
      'playwright',
      'test',
      'tests/e2e/offline.spec.ts',
      '--project=offline-desktop',
    ],
    dir,
  );
  const ok = result.status !== 0 && result.output.includes(OUTSIDE_URL);
  return {
    name: OFFLINE_NAME,
    ok,
    text: `playwright offline spec  exit ${String(result.status)}  ${ok ? `names ${OUTSIDE_URL}` : `does not name ${OUTSIDE_URL}: ${result.output.slice(-600)}`}`,
  };
}

// `node scripts/check-the-checks.mjs [--group=core|commands|mutants] [--shard=k/n] [<text>]` runs the faults of one group, or all, and only those whose name contains <text>. A shard takes every nth mutation fault.
const GROUPS = ['core', 'commands', 'mutants'];
const args = process.argv.slice(2);
const groupArg = args.find((arg) => arg.startsWith('--group='));
const group = groupArg?.slice('--group='.length) ?? '';
if (group !== '' && !GROUPS.includes(group)) {
  throw new Error(`--group must be one of ${GROUPS.join(', ')}`);
}
const shardArg = args.find((arg) => arg.startsWith('--shard='));
const [shardIndex = 1, shardCount = 1] = (
  shardArg?.slice('--shard='.length) ?? '1/1'
)
  .split('/')
  .map(Number);
if (
  !Number.isInteger(shardIndex) ||
  !Number.isInteger(shardCount) ||
  shardIndex < 1 ||
  shardIndex > shardCount
) {
  throw new Error('--shard must be k/n with 1 <= k <= n');
}
/** @param {number} position */
const inShard = (position) => position % shardCount === shardIndex - 1;
const only = args.find((arg) => !arg.startsWith('--')) ?? '';
/** @param {string} name */
const inGroup = (name) => group === '' || group === name;
/** @param {{ name: string }} fault */
const wanted = ({ name }) => name.includes(only);
const sharedNames = [...LINT_FAULTS, TYPE_FAULT, FORMAT_FAULT, ...RULE_FAULTS];

const limit = limiter(fanout(Infinity));
let failed = false;
try {
  await sweepStale(PREFIX);
  const [shared, scripts, commands, offline, imageAlt, ...mutation] =
    await Promise.all([
      inGroup('core') && sharedNames.some(wanted) ? limit(sharedRows) : [],
      inGroup('core')
        ? Promise.all([
            ...SCRIPT_CASES.filter(wanted).map((fault) =>
              limit(() => scriptRow(fault)),
            ),
            limit(gateRows),
            ...HOOK_CASES.filter(wanted).map((fault) =>
              limit(() => hookRow(fault)),
            ),
          ]).then((rows) => rows.flat())
        : [],
      limit(() =>
        commandRows(inGroup('commands') ? COMMAND_FAULTS.filter(wanted) : []),
      ),
      inGroup('commands') && wanted({ name: OFFLINE_NAME })
        ? limit(offlineRow)
        : [],
      inGroup('commands') && wanted(IMAGE_ALT_FAULT) ? limit(imageAltRow) : [],
      ...MUTATION_FAULTS.map((fault, position) =>
        inGroup('mutants') && inShard(position) && wanted(fault)
          ? limit(() => mutationRow(fault))
          : [],
      ),
    ]);
  const lintCount = LINT_FAULTS.length;
  const order = [
    ...shared.slice(0, lintCount + 2),
    ...mutation.flat(),
    ...commands,
    ...shared.slice(lintCount + 2),
    ...scripts,
    ...[offline].flat(),
    ...[imageAlt].flat(),
  ];
  for (const { name, ok, text } of order.filter(wanted)) {
    failed ||= !ok;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${text}`);
  }
} finally {
  cleanupSync();
}

process.exit(failed ? 1 : 0);
