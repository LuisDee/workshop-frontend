/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'phone matrix loses the iPhone 17e row',
  file: 'scripts/phones.mjs',
  edit: { from: "'iPhone 17e', ", to: '' },
  command: 'test:unit -- tests/unit/phone-matrix.test.ts',
};

export default fault;
