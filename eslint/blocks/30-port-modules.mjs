import {
  portImplementations,
  portModules,
  restrictPortImports,
} from '../shared.mjs';

export default portModules.map((own) => ({
  files: [`src/${own}/**/*.ts`],
  rules: {
    'no-restricted-imports': restrictPortImports(
      portImplementations(portModules.filter((name) => name !== own)),
    ),
  },
}));
