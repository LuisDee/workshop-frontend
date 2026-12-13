import { SEED_PHONE } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'phone size: typed window-size argument in lab',
  file: 'lab/src/seeded-phone-size.js',
  content: `export const args = ['--window-size=${String(SEED_PHONE.across)},${String(SEED_PHONE.down)}'];\n`,
  rules: ['no-restricted-syntax'],
};

export default fault;
