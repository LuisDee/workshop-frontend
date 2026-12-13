import { vt } from '../../lib/fault-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'vitest: .only',
  file: 'tests/unit/seeded-only.test.ts',
  content: vt("test.only('seeded', () => {\n  expect(1).toBe(1);\n});"),
  rules: ['vitest/no-focused-tests'],
};

export default fault;
