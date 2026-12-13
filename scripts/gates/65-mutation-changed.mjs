import { MUTATION_PATHSPEC } from '../lib/pathspecs.mjs';

export default {
  name: 'mutation-changed',
  script: 'test:mutation:changed',
  reads: [`${MUTATION_PATHSPEC}/**`],
};
