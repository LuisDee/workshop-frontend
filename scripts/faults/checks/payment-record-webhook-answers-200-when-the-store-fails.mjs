/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: the webhook answers 200 when the store fails',
  file: 'src/record/webhook.ts',
  edit: {
    from: `return reply(500, 'not stored');`,
    to: `return reply(200, 'not stored');`,
  },
  command: 'test:unit -- tests/unit/record-webhook.test.ts',
};

export default fault;
