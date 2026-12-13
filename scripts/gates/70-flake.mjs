import { FLAKE_PATHSPEC } from '../lib/pathspecs.mjs';

export default {
  name: 'flake',
  script: 'test:flake',
  setup: 'playwright',
  nightly: true,
  reads: [`${FLAKE_PATHSPEC}/**`],
};
