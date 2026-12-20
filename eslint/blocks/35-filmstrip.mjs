import globals from 'globals';

export default {
  files: ['scripts/filmstrip.mjs', 'scripts/email-preview.mjs'],
  languageOptions: { globals: { ...globals.node, ...globals.browser } },
};
