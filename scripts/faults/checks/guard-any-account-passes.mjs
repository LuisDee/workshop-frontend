/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'guard: the account pin accepts every account',
  file: 'src/env/guard.ts',
  edit: {
    from: "given === undefined || given === '' || given === pinned",
    to: 'true',
  },
  command: 'test:unit -- tests/unit/guard.test.ts',
};

export default fault;
