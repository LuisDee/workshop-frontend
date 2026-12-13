import globals from 'globals';
import { root, typed } from '../shared.mjs';

export default {
  files: ['**/*.ts', '**/*.mjs'],
  extends: typed,
  languageOptions: {
    globals: { ...globals.node },
    parserOptions: {
      projectService: true,
      tsconfigRootDir: root,
    },
  },
};
