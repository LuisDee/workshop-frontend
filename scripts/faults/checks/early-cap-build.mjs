/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'early cap: build selects a full early link',
  file: 'src/payments/real.ts',
  edit: {
    from: '? (sellingTier(',
    to: "? (priceAt(workshop, request).tier === 'early' ? 'early' : sellingTier(",
  },
  command: 'test:unit -- tests/unit/payments-real.test.ts',
};
export default fault;
