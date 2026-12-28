/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'early cap: return reopens early',
  file: 'src/stripe/plan.ts',
  edit: {
    from: 'desired.earlyPlaces - earlySold(ours)',
    to: 'desired.earlyPlaces - earlySold(ours) + (desired.placesReturned ?? 0)',
  },
  command: 'test:unit -- tests/unit/early-cap.test.ts',
};
export default fault;
