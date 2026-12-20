/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: the judge calls a run that ended incomplete ok',
  file: 'src/record/status.ts',
  edit: {
    from: `    !latest.complete ||
`,
    to: ``,
  },
  command: 'test:unit -- tests/unit/record-status.test.ts',
};

export default fault;
