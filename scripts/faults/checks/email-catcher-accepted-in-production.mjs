/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'email: catcher accepted in production',
  file: 'src/email/config.ts',
  edit: {
    from: "if (modeText === 'catcher') {\n    if (production) {",
    to: "if (modeText === 'catcher') {\n    if (production && modeText !== 'catcher') {",
  },
  command: 'test:unit -- tests/unit/email-config.test.ts',
};

export default fault;
