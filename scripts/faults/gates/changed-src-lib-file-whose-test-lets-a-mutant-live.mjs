import {
  put,
  commitAll,
  BAND,
  STRONG_BAND_TEST,
  WEAK_BAND_TEST,
} from '../../lib/gate-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').GateFault} */
const fault = {
  name: 'changed src/lib file whose test lets a mutant live',
  command: 'test:mutation:changed',
  git: true,
  clean: async (dir) => {
    await put(dir, 'src/lib/band.ts', BAND);
    await put(dir, 'tests/unit/band.test.ts', STRONG_BAND_TEST);
    commitAll(dir);
  },
  seed: (dir) => put(dir, 'tests/unit/band.test.ts', WEAK_BAND_TEST),
};

export default fault;
