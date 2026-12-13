import {
  portImplementations,
  portModules,
  restrictPortImports,
} from '../shared.mjs';

export default {
  files: ['**/*.ts', '**/*.mts', '**/*.mjs', '**/*.astro'],
  ignores: portModules.map((name) => `src/${name}/**`),
  rules: {
    'no-restricted-imports': restrictPortImports(
      portImplementations(portModules),
    ),
  },
};
