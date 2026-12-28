/** @type {import('../../lib/fault-registry.mjs').PlaywrightFault} */
const fault = {
  kind: 'playwright',
  name: 'early cap: ticket link stays behind',
  changes: [
    {
      file: 'src/availability/ticket.ts',
      edit: { from: "card.setAttribute('href', href);", to: '' },
    },
  ],
  spec: 'tests/e2e/early-bird-cap.spec.ts',
  project: 'offline-desktop',
  grep: 'a fresh page and a restored tab',
  fails: [
    'a fresh page and a restored tab switch both Buy links when the last early ticket sells',
  ],
};
export default fault;
