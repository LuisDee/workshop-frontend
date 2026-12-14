import { MUTATION_PATHSPEC } from '../lib/pathspecs.mjs';

export default {
  name: 'mutation-changed',
  script: 'test:mutation:changed',
  nightly: true,
  reads: [`${MUTATION_PATHSPEC}/**`],
};
