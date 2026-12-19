/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: a hand-made endpoint at the address stops the managed one from being repaired',
  file: 'src/stripe/webhook-endpoint.ts',
  edit: {
    from: '    repair: planManaged(desired, observed, store, recreate, reports),',
    to: "    repair:\n      reports.length > 0\n        ? { kind: 'none' }\n        : planManaged(desired, observed, store, recreate, reports),",
  },
  command: 'test:unit -- tests/unit/stripe-endpoint.test.ts',
};

export default fault;
