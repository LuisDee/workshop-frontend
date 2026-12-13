import { vtTest } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'vitest: toBeDefined only',
  file: 'tests/unit/seeded-defined.test.ts',
  content: vtTest('  expect(1 + 1).toBeDefined();'),
  rules: ['vitest/no-restricted-matchers'],
};

export default fault;
