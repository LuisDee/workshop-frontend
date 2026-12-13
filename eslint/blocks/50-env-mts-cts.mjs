import tseslint from 'typescript-eslint';
import { noEnvReads } from '../shared.mjs';

export default {
  files: ['**/*.mts', '**/*.cts'],
  languageOptions: { parser: tseslint.parser },
  rules: { 'no-restricted-syntax': noEnvReads },
};
