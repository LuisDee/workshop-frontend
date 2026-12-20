/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'email: refunded payment still sent',
  file: 'src/email/drain.ts',
  edit: {
    from: "if (state === 'refunded') return 'refunded';",
    to: '',
  },
  command: 'test:unit -- tests/unit/email-drain.test.ts',
};

export default fault;
