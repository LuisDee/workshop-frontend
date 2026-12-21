/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'preview settings: a key outside the list is accepted',
  file: 'scripts/lib/preview-settings.mjs',
  edit: {
    from: '!SETTING_NAMES.includes(key)',
    to: 'false',
  },
  command: 'test:unit -- tests/unit/preview-settings.test.ts',
};

export default fault;
