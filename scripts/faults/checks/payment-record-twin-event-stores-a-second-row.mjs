/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: the same twin event stores a second row',
  file: 'src/record/d1-ledger.ts',
  edit: {
    from: `WHERE event_id = ?1 OR (object_key = ?3 AND event_type = ?4)`,
    to: `WHERE event_id = ?1`,
  },
  command: 'test:unit -- tests/unit/record-ledger.test.ts',
};

export default fault;
