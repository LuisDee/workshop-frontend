/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'images: a rendered image over its byte budget',
  file: 'scripts/images/budgets.mjs',
  edit: {
    from: 'gif: { budgetBytes: 150_000 }',
    to: 'gif: { budgetBytes: 1 }',
  },
  command: 'images:check -- --dir tests/fixtures/images',
};

export default fault;
