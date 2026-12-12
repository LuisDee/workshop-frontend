import { spawnSync } from 'node:child_process';
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skipped = new Set([
  'node_modules',
  'dist',
  '.git',
  '.astro',
  'evidence',
  '.stryker-tmp',
  '.playwright-mcp',
]);

/**
 * @typedef {{ name: string; file: string; command: string } & (
 *   | { content: string; edit?: undefined }
 *   | { content?: undefined; edit: { from: string; to: string } }
 * )} Fault
 */

/** @type {Fault[]} */
const FAULTS = [
  {
    name: 'unused variable',
    file: 'scripts/seeded-unused-variable.mjs',
    content: 'const unused = 1;\n',
    command: 'lint',
  },
  {
    name: 'floating promise',
    file: 'src/seeded-floating-promise.ts',
    content: 'Promise.resolve(1);\n',
    command: 'lint',
  },
  {
    name: 'stale eslint-disable directive',
    file: 'src/seeded-stale-directive.ts',
    content:
      '// eslint-disable-next-line no-console\nexport const value = 1;\n',
    command: 'lint',
  },
  {
    name: 'type error in astro file',
    file: 'src/pages/seeded-type-error.astro',
    content:
      "---\nconst count: number = 'not a number';\n---\n\n<p>{count}</p>\n",
    command: 'typecheck',
  },
  {
    name: 'badly formatted astro file',
    file: 'src/pages/seeded-bad-format.astro',
    content: '---\n---\n<div    class="a"   >   <p>x</p></div>\n',
    command: 'format:check',
  },
  {
    name: 'price test loses its assertion',
    file: 'tests/unit/price.test.ts',
    edit: {
      from: `    expect(formatPrice(minorUnits, code)).toBe(
      expectedPrice(minorUnits, symbol, decimals),
    );
`,
      to: '    void [minorUnits, code, symbol, decimals];\n',
    },
    command: 'test:mutation',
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

/** @type {{ name: string; file: string; content: string; rules: string[] }[]} */
const RULE_FAULTS = [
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
      "test.skip(process.env.SEEDED === '1');\n\ntest('seeded', async ({ page }) => {\n  await page.goto('/');\n  await expect(page).toHaveTitle('Workshop');\n});",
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
 * @param {string} command
 */
function run(dir, command) {
  const result = spawnSync('npm', ['run', command], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, CI: '1' },
  });
  return {
    status: result.status ?? 1,
    output: `${result.stdout}${result.stderr}`,
  };
}

/** @param {Fault} fault */
async function check(fault) {
  const dir = await mkdtemp(path.join(tmpdir(), 'check-the-checks-'));
  try {
    await cp(root, dir, {
      recursive: true,
      filter: (source) => !skipped.has(path.basename(source)),
    });
    await symlink(
      path.join(root, 'node_modules'),
      path.join(dir, 'node_modules'),
    );

    const baseline = run(dir, fault.command);
    if (baseline.status !== 0) {
      return {
        status: baseline.status,
        ok: false,
        note: 'baseline already fails',
      };
    }

    const target = path.join(dir, fault.file);
    if (fault.edit === undefined) {
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, fault.content);
    } else {
      const original = await readFile(target, 'utf8');
      if (!original.includes(fault.edit.from)) {
        return { status: 1, ok: false, note: 'edit target not found' };
      }
      await writeFile(target, original.replace(fault.edit.from, fault.edit.to));
    }
    const seeded = run(dir, fault.command);
    return { status: seeded.status, ok: seeded.status !== 0, note: '' };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** @typedef {{ filePath: string; messages: { ruleId: string | null }[] }[]} EslintReport */

/** @type {(text: string) => EslintReport} */
const parseReport = JSON.parse;

/**
 * @param {string} dir
 * @param {string[]} files
 * @returns {{ status: number; fired: Map<string, Set<string>> }}
 */
function lintFiles(dir, files) {
  const result = spawnSync(
    'npx',
    ['eslint', '--max-warnings', '0', '--format', 'json', ...files],
    { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  const report = parseReport(result.stdout);
  /** @type {Map<string, Set<string>>} */
  const fired = new Map();
  for (const { filePath, messages } of report) {
    fired.set(
      path.relative(dir, filePath),
      new Set(messages.map(({ ruleId }) => ruleId ?? 'parse-error')),
    );
  }
  return { status: result.status ?? 1, fired };
}

async function checkRuleFaults() {
  const dir = await realpath(
    await mkdtemp(path.join(tmpdir(), 'check-the-checks-')),
  );
  try {
    await cp(root, dir, {
      recursive: true,
      filter: (source) => !skipped.has(path.basename(source)),
    });
    await symlink(
      path.join(root, 'node_modules'),
      path.join(dir, 'node_modules'),
    );

    const baseline = lintFiles(dir, ['tests']);
    const baselineClean = baseline.status === 0;

    for (const fault of RULE_FAULTS) {
      const target = path.join(dir, fault.file);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, fault.content);
    }
    const seeded = lintFiles(
      dir,
      RULE_FAULTS.map(({ file }) => file),
    );

    return RULE_FAULTS.map((fault) => {
      const fired = [...(seeded.fired.get(fault.file) ?? [])].sort();
      const expected = [...fault.rules].sort();
      const ok = baselineClean && fired.join(',') === expected.join(',');
      const note = baselineClean ? '' : ' (baseline already fails)';
      return {
        name: fault.name,
        ok,
        text: `eslint fired ${fired.join(', ') || 'nothing'}${ok ? '' : `, expected ${expected.join(', ')}`}${note}`,
      };
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

let failed = false;
for (const fault of FAULTS) {
  const { status, ok, note } = await check(fault);
  failed ||= !ok;
  const suffix = note === '' ? '' : ` (${note})`;
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${fault.name}  npm run ${fault.command}  exit ${String(status)}${suffix}`,
  );
}
for (const { name, ok, text } of await checkRuleFaults()) {
  failed ||= !ok;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${text}`);
}

process.exit(failed ? 1 : 0);
