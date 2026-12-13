import { FACTS_PRICE, FACTS_DIR, FACTS_FILE } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'facts: price typed outside the content file',
  file: 'src/seeded-price.ts',
  content: `export const price = ${String(FACTS_PRICE)};\n`,
  rules: ['no-restricted-syntax'],
  says: `${FACTS_DIR}/${FACTS_FILE ?? ''}`,
};

export default fault;
