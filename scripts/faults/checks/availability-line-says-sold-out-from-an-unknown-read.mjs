/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'availability line says sold out from an unknown read',
  file: 'src/lib/availability-line.ts',
  edit: {
    from: "if (read?.places.kind !== 'known') return LIMITED;",
    to: "if (read?.places.kind !== 'known') return { kind: 'sold-out' };",
  },
  command: 'test:unit -- tests/unit/availability-line.test.ts',
};

export default fault;
