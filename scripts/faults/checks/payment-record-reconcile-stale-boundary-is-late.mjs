/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: the judge calls a run one second past the stale boundary ok',
  file: 'src/record/status.ts',
  edit: {
    from: `ageSeconds > STALE_AFTER_SECONDS`,
    to: `ageSeconds > STALE_AFTER_SECONDS + 1`,
  },
  command: 'test:unit -- tests/unit/record-status.test.ts',
};

export default fault;
