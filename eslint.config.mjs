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

/** @type {{ selector: string; message: string }[]} */
const testRestrictedSyntax = [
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
    files: ['scripts/filmstrip.mjs'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ['**/*.astro'],
    extends: [...typed, astro.configs.recommended],
    languageOptions: {
      globals: { ...globals.browser },
      parserOptions: {
        projectService: false,
        project: true,
        tsconfigRootDir: import.meta.dirname,
        extraFileExtensions: ['.astro'],
      },
    },
  },
  {
    files: ['tests/**/*.ts'],
    rules: { 'no-restricted-syntax': ['error', ...testRestrictedSyntax] },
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
    files: ['tests/unit/**/*.test.ts'],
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
