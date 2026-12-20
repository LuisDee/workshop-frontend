/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: a reconcile rerun inserts a fact the ledger already holds',
  file: 'src/record/reconcile.ts',
  edit: {
    from: `  const eventIds = new Set(ledgerRows.map((row) => row.eventId));
  const typed = new Set(
    ledgerRows.map((row) => \`\${row.objectKey}\\u0000\${row.eventType}\`),
  );
  const keys = new Set(ledgerRows.map((row) => row.objectKey));`,
    to: `  const eventIds = new Set<string>();
  const typed = new Set<string>();
  const keys = new Set<string>();`,
  },
  command: 'test:unit -- tests/unit/record-reconcile.test.ts',
};

export default fault;
