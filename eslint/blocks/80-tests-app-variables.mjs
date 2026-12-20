import { appVariableSelectors, testRestrictedSyntax } from '../shared.mjs';

export default {
  files: [
    'tests/e2e/drill-helpers.ts',
    'tests/e2e/fixtures.ts',
    'tests/email/catcher.test.ts',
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
};
