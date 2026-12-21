/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'preview settings: a webhook secret that is not whsec_ is accepted',
  file: 'scripts/lib/preview-settings.mjs',
  edit: {
    from: "!secret.startsWith('whsec_')",
    to: "!secret.startsWith('')",
  },
  command: 'test:unit -- tests/unit/preview-settings.test.ts',
};

export default fault;
