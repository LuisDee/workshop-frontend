import { envSelectors, testRestrictedSyntax } from '../shared.mjs';

export default {
  files: ['tests/**/*.ts'],
  rules: {
    'no-restricted-syntax': ['error', ...envSelectors, ...testRestrictedSyntax],
  },
};
