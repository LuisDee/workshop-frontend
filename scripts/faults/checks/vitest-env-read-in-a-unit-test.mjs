import { vtTest } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'vitest: env read in a unit test',
  file: 'tests/unit/seeded-env-read.test.ts',
  content: vtTest('  expect(process.env.STRIPE_SECRET_KEY).toBe(undefined);'),
  rules: ['no-restricted-syntax'],
};

export default fault;
