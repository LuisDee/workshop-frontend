/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: the webhook accepts a stale signature',
  file: 'src/record/webhook.ts',
  edit: {
    from: `        undefined,
        crypto,`,
    to: `        Number.MAX_SAFE_INTEGER,
        crypto,`,
  },
  command: 'test:unit -- tests/unit/record-webhook.test.ts',
};

export default fault;
