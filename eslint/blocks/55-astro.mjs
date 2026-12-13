import astro from 'eslint-plugin-astro';
import globals from 'globals';
import { root, typed } from '../shared.mjs';

export default {
  files: ['**/*.astro'],
  extends: [...typed, astro.configs.recommended],
  languageOptions: {
    globals: { ...globals.browser, astroHTML: 'readonly' },
    parserOptions: {
      projectService: false,
      project: true,
      tsconfigRootDir: root,
      extraFileExtensions: ['.astro'],
    },
  },
};
