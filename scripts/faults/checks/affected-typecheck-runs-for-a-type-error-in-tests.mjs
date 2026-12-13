/** @type {import('../../lib/fault-registry.mjs').AffectedFault} */
const fault = {
  kind: 'affected',
  name: 'affected: typecheck runs and fails for a type error in tests',
  gate: 'typecheck',
  file: 'tests/unit/seeded-affected-type.ts',
  content: "export const count: number = 'not a number';\n",
};

export default fault;
