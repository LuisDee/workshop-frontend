/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'early cap: cap ignored',
  file: 'src/stripe/plan.ts',
  edit: {
    from: 'Math.min(remainingEarly, left - reserve)',
    to: 'left - reserve',
  },
  command: 'test:unit -- tests/unit/early-cap.test.ts',
};
export default fault;
