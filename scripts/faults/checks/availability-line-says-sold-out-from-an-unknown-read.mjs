/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'availability line says sold out from an unknown read',
  file: 'src/lib/availability-line.ts',
  edit: {
    from: "read?.places.kind !== 'closed') {\n    return LIMITED;",
    to: "read?.places.kind !== 'closed') {\n    return { kind: 'sold-out' };",
  },
  command: 'test:unit -- tests/unit/availability-line.test.ts',
};

export default fault;
