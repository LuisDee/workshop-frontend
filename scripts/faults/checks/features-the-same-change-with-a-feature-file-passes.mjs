import { FEATURES_DIR } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').ScriptFault} */
const fault = {
  kind: 'script',
  name: 'features: the same change with a feature file passes',
  script: 'scripts/check-features.mjs',
  args: ['--changed', 'src/pages/index.astro', `${FEATURES_DIR}x.md`],
  exit: 0,
};

export default fault;
