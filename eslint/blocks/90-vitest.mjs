import vitest from '@vitest/eslint-plugin';
import { restrictedMatchers } from '../shared.mjs';

export default {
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
};
