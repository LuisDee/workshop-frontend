import { noEnvReads } from '../shared.mjs';

export default {
  files: ['**/*.ts', '**/*.mjs', '**/*.astro'],
  rules: { 'no-restricted-syntax': noEnvReads },
};
