import {
  appVariableFiles,
  envSelectors,
  phoneSizeFiles,
  phoneSizeRestrictedSyntax,
} from '../shared.mjs';

export default {
  files: phoneSizeFiles,
  ignores: appVariableFiles,
  rules: {
    'no-restricted-syntax': [
      'error',
      ...envSelectors,
      ...phoneSizeRestrictedSyntax,
    ],
  },
};
