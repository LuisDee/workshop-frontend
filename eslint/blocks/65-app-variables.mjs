import {
  appVariableFiles,
  appVariableSelectors,
  phoneSizeRestrictedSyntax,
} from '../shared.mjs';

export default {
  files: appVariableFiles,
  rules: {
    'no-restricted-syntax': [
      'error',
      ...appVariableSelectors,
      ...phoneSizeRestrictedSyntax,
    ],
  },
};
