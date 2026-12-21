/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'live setup: account checks leak a personal field',
  file: 'src/stripe/real.ts',
  edit: {
    from: '          businessName: account.business_profile?.name ?? null,',
    to: '          businessName: account.business_profile?.name ?? null,\n          email: account.email,',
  },
  command: 'test:unit -- tests/unit/stripe-account-checks.test.ts',
};

export default fault;
