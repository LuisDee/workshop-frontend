/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: the status route adds a buyer email to its answer',
  file: 'src/record/status-handler.ts',
  edit: {
    from: `JSON.stringify(judge({ latest, now: deps.now(), emails }))`,
    to: `JSON.stringify({
          ...judge({ latest, now: deps.now(), emails }),
          buyerEmail: 'buyer@example.com',
        })`,
  },
  command: 'test:unit -- tests/unit/record-status.test.ts',
};

export default fault;
