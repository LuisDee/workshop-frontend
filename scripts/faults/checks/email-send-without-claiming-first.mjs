/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'email: send without claiming first',
  file: 'src/email/drain.ts',
  edit: {
    from: "if ((await write(state.nextSeq, 'claimed')) === 'taken') {",
    to: "if ((await Promise.resolve('inserted')) === 'taken') {",
  },
  command: 'test:unit -- tests/unit/email-drain.test.ts',
};

export default fault;
