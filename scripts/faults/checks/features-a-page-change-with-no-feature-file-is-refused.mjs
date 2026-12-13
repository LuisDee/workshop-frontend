import { FEATURES_DIR } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').ScriptFault} */
const fault = {
  kind: 'script',
  name: 'features: a page change with no feature file is refused',
  script: 'scripts/check-features.mjs',
  args: ['--changed', 'src/pages/index.astro'],
  exit: 1,
  says: FEATURES_DIR,
};

export default fault;
