import { readdirSync, readFileSync } from 'node:fs';
import js from '@eslint/js';
import vitest from '@vitest/eslint-plugin';
import { defineConfig, globalIgnores } from 'eslint/config';
import astro from 'eslint-plugin-astro';
import playwright from 'eslint-plugin-playwright';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const typed = [
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
];

const restrictedMatchers = {
  toBeTruthy: 'Assert the exact value, not just that it is truthy.',
  toBeDefined: 'Assert the exact value, not just that it is defined.',
};

const sleepNames = '/^(setTimeout|setInterval|setImmediate|sleep|delay|wait)$/';
const snapshotNames = '/^(toHaveScreenshot|toMatchSnapshot)$/';
const propModifiers = '/^(only|skip|todo|fails)$/';
const propCalls = [
  "CallExpression[callee.type='CallExpression'][callee.callee.property.name='prop']",
  "CallExpression[callee.type='CallExpression'][callee.callee.object.property.name='prop']",
];
const propConditionals = [
  'IfStatement',
  'ConditionalExpression',
  'LogicalExpression',
  'SwitchStatement',
];
const expectCalls = [
  "CallExpression[callee.name='expect']",
  "CallExpression[callee.object.name='expect']",
];

const typedPhoneSize =
  'Use devices[...] or the table in scripts/phones.mjs, not a typed phone size.';
const phoneWidth =
  "Property[key.name='width'][value.value>=280][value.value<=500]";
const phoneHeight =
  "Property[key.name='height'][value.value>=500][value.value<=1000]";
const phoneSizeString = String.raw`Literal[value=/window-size=(2[89][0-9]|3[0-9]{2}|4[0-9]{2}|500)[x,](5[0-9]{2}|[6-9][0-9]{2}|1000)($|[^0-9])/]`;

/** @type {{ selector: string; message: string }[]} */
const phoneSizeRestrictedSyntax = [
  {
    selector: `ObjectExpression:has(> ${phoneWidth}):has(> ${phoneHeight})`,
    message: typedPhoneSize,
  },
  { selector: phoneSizeString, message: typedPhoneSize },
];

/** @type {{ selector: string; message: string }[]} */
const testRestrictedSyntax = [
  ...phoneSizeRestrictedSyntax,
  {
    selector: `CallExpression[callee.name=${sleepNames}]`,
    message: 'A test must not sleep. Wait on something the page shows.',
  },
  {
    selector: `CallExpression[callee.property.name=${sleepNames}]`,
    message: 'A test must not sleep. Wait on something the page shows.',
  },
  {
    selector: String.raw`ImportDeclaration[source.value=/^(node:)?timers(\/promises)?$/]`,
    message: 'A test must not import timers. Wait on something the page shows.',
  },
  {
    selector: `CallExpression[callee.property.name=${snapshotNames}][arguments.length=0]`,
    message: 'A snapshot needs a name.',
  },
  {
    selector: `CallExpression[callee.property.name=${snapshotNames}][arguments.0.type='ObjectExpression']`,
    message: 'A snapshot needs a name as its first argument.',
  },
  {
    selector: `MemberExpression[object.property.name='prop'][property.name=${propModifiers}]`,
    message:
      'test.prop must not be focused, skipped, todo or expected to fail.',
  },
  {
    selector: `MemberExpression[property.name='prop'][object.property.name=${propModifiers}]`,
    message:
      'test.prop must not be focused, skipped, todo or expected to fail.',
  },
  ...propCalls.map((call) => ({
    selector: `${call}:not(:has(${expectCalls.join(', ')}))`,
    message: 'A test.prop test must assert with expect.',
  })),
  ...propCalls.map((call) => ({
    selector: `${call} > :function :matches(${propConditionals.join(', ')})`,
    message: 'A test.prop body must not branch around its assertion.',
  })),
];

const envSelectors = [
  {
    selector: "MemberExpression[object.name='process'][property.name='env']",
    message:
      'Do not read process.env. Declare the variable in src/env/schema.ts and parse it in src/env/parse.ts.',
  },
  {
    selector: "MemberExpression[object.name='process'][property.value='env']",
    message:
      'Do not read process.env. Declare the variable in src/env/schema.ts and parse it in src/env/parse.ts.',
  },
  {
    selector:
      "ImportDeclaration[source.value=/^(node:)?process$/] ImportSpecifier[imported.name='env']",
    message:
      'Do not import env from node:process. Declare the variable in src/env/schema.ts.',
  },
  {
    selector:
      "MemberExpression[object.type='MetaProperty'][property.name='env']",
    message:
      'Do not read import.meta.env. Use the astro:env schema in src/env/schema.ts.',
  },
  {
    selector:
      "MemberExpression[object.type='MetaProperty'][property.value='env']",
    message:
      'Do not read import.meta.env. Use the astro:env schema in src/env/schema.ts.',
  },
];

const appVariableNames = '/^(STRIPE_|APP_ENV$|OFFLINE$)/';
const appVariableMessage =
  'Do not read an app or Stripe variable here. Declare it in src/env/schema.ts and parse it in src/env/parse.ts.';
const envObjects = [
  "[object.object.name='process'][object.property.name='env']",
  "[object.object.name='process'][object.property.value='env']",
  "[object.object.type='MetaProperty'][object.property.name='env']",
];
const envInits = [
  "[init.object.name='process'][init.property.name='env']",
  "[init.object.name='process'][init.property.value='env']",
  "[init.object.type='MetaProperty'][init.property.name='env']",
];

/** @type {{ selector: string; message: string }[]} */
const appVariableSelectors = [
  ...envObjects.flatMap((object) =>
    ['name', 'value'].map((key) => ({
      selector: `MemberExpression${object}[property.${key}=${appVariableNames}]`,
      message: appVariableMessage,
    })),
  ),
  ...envInits.flatMap((init) =>
    ['name', 'value'].map((key) => ({
      selector: `VariableDeclarator${init} > ObjectPattern > Property[key.${key}=${appVariableNames}]`,
      message: appVariableMessage,
    })),
  ),
];

const noEnvReads = ['error', ...envSelectors];

const appVariableFiles = [
  'lab/vite.config.js',
  'playwright.config.ts',
  'scripts/check-credit.mjs',
  'scripts/check-features.mjs',
  'formal/sync-planner/harness.test.ts',
  'scripts/check-the-checks.mjs',
  'scripts/check-the-gates.mjs',
  'scripts/doctor.mjs',
  'scripts/formal-sync.mjs',
  'scripts/gates.mjs',
  'scripts/heavy.mjs',
  'scripts/lighthouse-variance.mjs',
  'scripts/lighthouse.mjs',
  'scripts/lib/fanout.mjs',
  'scripts/lib/scratch-copy.mjs',
  'scripts/media.mjs',
  'scripts/scratch-tmp.mjs',
];
const phoneSizeFiles = [
  'scripts/**/*.{js,mjs,ts}',
  'lab/**/*.{js,mjs,ts}',
  '.claude/skills/**/*.{js,mjs,ts}',
  'playwright.config.ts',
];

const portModules = ['payments', 'booking'];
/** @param {string[]} names */
const portImplementations = (names) =>
  names.flatMap((name) => [`**/${name}/real*`, `**/${name}/offline*`]);
/** @param {string[]} group */
const restrictPortImports = (group) => [
  'error',
  {
    patterns: [
      {
        group,
        message:
          'Import the port from src/ports.ts. Only its own module may import an implementation.',
      },
    ],
  },
];

/** @type {(text: string) => { price?: number; capacity?: number; earlyBird?: { price?: number } }} */
const parseFacts = JSON.parse;

const workshopsDir = 'src/content/workshops';

/** @type {{ selector: string; message: string }[]} */
const factRestrictedSyntax = [];
for (const name of readdirSync(workshopsDir).filter((file) =>
  file.endsWith('.json'),
)) {
  const where = `${workshopsDir}/${name}`;
  const facts = parseFacts(readFileSync(where, 'utf8'));
  /** @type {[string, number | undefined][]} */
  const numbers = [
    ['price', facts.price],
    ['earlyBird.price', facts.earlyBird?.price],
    ['capacity', facts.capacity],
  ];
  for (const [field, value] of numbers) {
    if (value === undefined) continue;
    factRestrictedSyntax.push({
      selector: `Literal[value=${String(value)}]`,
      message: `${field} lives in ${where} (${field}). Read it from the content collection.`,
    });
  }
}
factRestrictedSyntax.push({
  selector: String.raw`Literal[value=/\d{4}-\d{2}-\d{2}(?!\.[a-z])/], TemplateElement[value.raw=/\d{4}-\d{2}-\d{2}(?!\.[a-z])/]`,
  message: `A date lives in ${workshopsDir}/*.json. Read it from the content collection.`,
});

const rawImgRestrictedSyntax = [
  {
    selector: "JSXElement[openingElement.name.name='img']",
    message:
      'A raw <img> has no width, height, format or lazy loading. Use ContentImage (src/components/ContentImage.astro).',
  },
];

export default defineConfig(
  globalIgnores([
    'dist/',
    '.astro/',
    '.cloudflare/',
    '.wrangler/',
    'node_modules/',
    '.stryker-tmp/',
  ]),
  {
    linterOptions: { reportUnusedDisableDirectives: 'error' },
  },
  {
    files: ['**/*.ts', '**/*.mjs'],
    extends: typed,
    languageOptions: {
      globals: { ...globals.node },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ['**/*.ts', '**/*.mts', '**/*.mjs', '**/*.astro'],
    ignores: portModules.map((name) => `src/${name}/**`),
    rules: {
      'no-restricted-imports': restrictPortImports(
        portImplementations(portModules),
      ),
    },
  },
  ...portModules.map((own) => ({
    files: [`src/${own}/**/*.ts`],
    rules: {
      'no-restricted-imports': restrictPortImports(
        portImplementations(portModules.filter((name) => name !== own)),
      ),
    },
  })),
  {
    files: ['scripts/filmstrip.mjs'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ['**/*.ts', '**/*.mjs', '**/*.astro'],
    rules: { 'no-restricted-syntax': noEnvReads },
  },
  {
    files: ['**/*.js', '**/*.cjs'],
    rules: { 'no-restricted-syntax': noEnvReads },
  },
  {
    files: ['**/*.mts', '**/*.cts'],
    languageOptions: { parser: tseslint.parser },
    rules: { 'no-restricted-syntax': noEnvReads },
  },
  {
    files: ['**/*.astro'],
    extends: [...typed, astro.configs.recommended],
    languageOptions: {
      globals: { ...globals.browser, astroHTML: 'readonly' },
      parserOptions: {
        projectService: false,
        project: true,
        tsconfigRootDir: import.meta.dirname,
        extraFileExtensions: ['.astro'],
      },
    },
  },
  {
    files: phoneSizeFiles,
    ignores: appVariableFiles,
    rules: {
      'no-restricted-syntax': [
        'error',
        ...envSelectors,
        ...phoneSizeRestrictedSyntax,
      ],
    },
  },
  {
    files: appVariableFiles,
    rules: {
      'no-restricted-syntax': [
        'error',
        ...appVariableSelectors,
        ...phoneSizeRestrictedSyntax,
      ],
    },
  },
  {
    files: ['src/**/*.{ts,js,mjs,astro}'],
    ignores: ['src/content/**', 'src/lib/content-schema.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...envSelectors,
        ...factRestrictedSyntax,
        ...rawImgRestrictedSyntax,
      ],
    },
  },
  {
    files: ['tests/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...envSelectors,
        ...testRestrictedSyntax,
      ],
    },
  },
  {
    files: [
      'tests/e2e/fixtures.ts',
      'tests/sandbox/sandbox.spec.ts',
      'tests/setup/stryker-seed.ts',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...appVariableSelectors,
        ...testRestrictedSyntax,
      ],
    },
  },
  {
    files: ['tests/e2e/**/*.spec.ts', 'tests/sandbox/**/*.spec.ts'],
    extends: [playwright.configs['flat/recommended']],
    rules: {
      'playwright/expect-expect': 'error',
      'playwright/no-wait-for-timeout': 'error',
      'playwright/no-focused-test': 'error',
      'playwright/no-skipped-test': ['error', { allowConditional: true }],
      'playwright/require-annotation-reason': 'error',
      'playwright/no-conditional-expect': 'error',
      'playwright/no-conditional-in-test': 'error',
      'playwright/no-restricted-matchers': ['error', restrictedMatchers],
      'playwright/no-networkidle': 'error',
      'playwright/no-force-option': 'error',
      'playwright/no-raw-locators': 'error',
      'playwright/prefer-native-locators': 'error',
      'playwright/no-nth-methods': 'error',
      'playwright/prefer-web-first-assertions': 'error',
    },
  },
  {
    files: ['tests/unit/**/*.test.ts', 'tests/contract/**/*.ts'],
    extends: [vitest.configs.recommended],
    plugins: { vitest },
    rules: {
      'vitest/expect-expect': 'error',
      'vitest/no-focused-tests': 'error',
      'vitest/no-disabled-tests': 'error',
      'vitest/no-conditional-expect': 'error',
      'vitest/no-conditional-in-test': 'error',
      'vitest/no-restricted-matchers': ['error', restrictedMatchers],
      'vitest/prefer-snapshot-hint': ['error', 'always'],
      'vitest/no-standalone-expect': [
        'error',
        { additionalTestBlockFunctions: ['test.prop'] },
      ],
    },
  },
);
