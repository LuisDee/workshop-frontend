import playwright from 'eslint-plugin-playwright';
import { restrictedMatchers } from '../shared.mjs';

export default {
  files: ['tests/e2e/**/*.spec.ts', 'tests/sandbox/**/*.spec.ts'],
  extends: [playwright.configs['flat/recommended']],
  rules: {
    'playwright/expect-expect': [
      'error',
      {
        assertFunctionNames: [
          'expect',
          'expectLimited',
          'expectLeft',
          'expectSoldOut',
        ],
      },
    ],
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
};
