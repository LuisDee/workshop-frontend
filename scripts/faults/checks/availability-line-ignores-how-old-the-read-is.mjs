/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'availability line ignores how old the read is',
  file: 'src/lib/availability-line.ts',
  edit: {
    from: 'if (age < 0 || age > FRESH_MS) return LIMITED;',
    to: 'void [age, FRESH_MS];',
  },
  command: 'test:unit -- tests/unit/availability-line.test.ts',
};

export default fault;
