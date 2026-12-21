import globals from 'globals';

export default {
  files: [
    'scripts/filmstrip.mjs',
    'scripts/email-preview.mjs',
    'scripts/lib/sandbox-run/steps.mjs',
  ],
  languageOptions: { globals: { ...globals.node, ...globals.browser } },
};
