import {
  appVariableSelectors,
  phoneSizeRestrictedSyntax,
} from '../shared.mjs';

export default {
  files: ['scripts/lib/receipt.mjs'],
  rules: {
    'no-restricted-syntax': [
      'error',
      ...appVariableSelectors,
      ...phoneSizeRestrictedSyntax,
    ],
  },
};
