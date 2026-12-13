import { vtTest } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'vitest: snapshot with no name',
  file: 'tests/unit/seeded-unnamed-snapshot.test.ts',
  content: vtTest('  expect({ a: 1 }).toMatchSnapshot();'),
  rules: ['no-restricted-syntax', 'vitest/prefer-snapshot-hint'],
};

export default fault;
