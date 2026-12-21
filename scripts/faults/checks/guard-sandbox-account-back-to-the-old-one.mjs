/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'guard: the sandbox account constant put back to the old account',
  file: 'src/env/guard.ts',
  edit: {
    from: "SANDBOX_ACCOUNT_ID = 'acct_1Uot77PUNjop5cR2'",
    to: "SANDBOX_ACCOUNT_ID = 'acct_1UlmcvDGJ9tJxXeB'",
  },
  command: 'test:unit -- tests/unit/guard.test.ts',
};

export default fault;
