/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'preview settings: a refused value is printed in the error',
  file: 'scripts/lib/preview-settings.mjs',
  edit: {
    from: '`pass entry ${entry} key ${key} is not a string`',
    to: '`pass entry ${entry} key ${key} is not a string: ${value}`',
  },
  command: 'test:unit -- tests/unit/preview-settings.test.ts',
};

export default fault;
