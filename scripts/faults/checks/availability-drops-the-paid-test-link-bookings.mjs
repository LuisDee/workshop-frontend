/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'availability: paid test link bookings not counted',
  file: 'src/availability/read.ts',
  edit: {
    from: '  if (sessions === 0) return 0;',
    to: '  if (sessions >= 0) return 0;',
  },
  command: 'test:unit -- tests/unit/availability.test.ts',
};

export default fault;
