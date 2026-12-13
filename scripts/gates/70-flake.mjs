import { FLAKE_PATHSPEC } from '../lib/pathspecs.mjs';

export default {
  name: 'flake',
  script: 'test:flake',
  setup: 'playwright',
  changes: [FLAKE_PATHSPEC],
};
