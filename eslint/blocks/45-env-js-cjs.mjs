import { noEnvReads } from '../shared.mjs';

export default {
  files: ['**/*.js', '**/*.cjs'],
  rules: { 'no-restricted-syntax': noEnvReads },
};
