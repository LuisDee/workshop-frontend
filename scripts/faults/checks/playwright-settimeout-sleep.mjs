import { pwPage } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'playwright: setTimeout sleep',
  file: 'tests/e2e/seeded-sleep.spec.ts',
  content: pwPage(
    '  await new Promise((resolve) => setTimeout(resolve, 500));',
  ),
  rules: ['no-restricted-syntax'],
};

export default fault;
