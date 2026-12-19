/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: the largest charge total wins over the newest',
  file: 'src/record/derive.ts',
  edit: {
    from: "const snapshot = rows.findLast((row) => row.kind === 'charge_refunded');",
    to: "const snapshot = rows\n    .filter((row) => row.kind === 'charge_refunded')\n    .sort((a, b) => a.amount - b.amount)\n    .at(-1);",
  },
  command: 'test:unit -- tests/unit/record-derive.test.ts',
};

export default fault;
