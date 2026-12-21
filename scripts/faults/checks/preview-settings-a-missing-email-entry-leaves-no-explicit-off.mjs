/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'preview settings: a missing email entry leaves no explicit off',
  file: 'scripts/lib/preview-settings.mjs',
  edit: {
    from: "EMAIL_MODE: 'off', ",
    to: '',
  },
  command: 'test:unit -- tests/unit/preview-settings.test.ts',
};

export default fault;
