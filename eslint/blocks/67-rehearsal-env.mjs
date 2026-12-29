import { phoneSizeRestrictedSyntax } from '../shared.mjs';

// The rehearsal takes its key from the process environment and never from a
// .env file, then hands the value to src/env/guard.ts.
export default {
  files: ['scripts/rehearse-corrected-email.mjs'],
  rules: {
    'no-restricted-syntax': ['error', ...phoneSizeRestrictedSyntax],
  },
};
