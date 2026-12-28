/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'early cap: inactive sales forgotten',
  file: 'src/stripe/offer.ts',
  edit: {
    from: "roleOfLink(link) === 'early'",
    to: "link.active && roleOfLink(link) === 'early'",
  },
  command: 'test:unit -- tests/unit/early-cap.test.ts',
};
export default fault;
