import {
  put,
  commitAll,
  flakySpec,
  FLAKY_FILE,
} from '../../lib/gate-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').GateFault} */
const fault = {
  name: 'spec that fails one run in five',
  command: 'test:flake',
  git: true,
  clean: async (dir) => {
    await put(dir, FLAKY_FILE, flakySpec(false));
    commitAll(dir);
  },
  seed: (dir) => put(dir, FLAKY_FILE, flakySpec(true)),
};

export default fault;
