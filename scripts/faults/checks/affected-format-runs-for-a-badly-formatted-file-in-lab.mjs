/** @type {import('../../lib/fault-registry.mjs').AffectedFault} */
const fault = {
  kind: 'affected',
  name: 'affected: format runs and fails for a badly formatted file in lab',
  gate: 'format',
  file: 'lab/src/seeded-affected-format.js',
  content: 'export const   x  =   1\n',
};

export default fault;
