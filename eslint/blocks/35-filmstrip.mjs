import globals from 'globals';

export default {
  files: ['scripts/filmstrip.mjs'],
  languageOptions: { globals: { ...globals.node, ...globals.browser } },
};
