/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'waiver: the workshop file asks for no tick box',
  file: 'src/content/workshops/beginner-heels-workshop.json',
  edit: {
    from: '"waiverRequired": true,',
    to: '"waiverRequired": false,',
  },
  command: 'test:unit -- tests/unit/waiver-on.test.ts',
};

export default fault;
