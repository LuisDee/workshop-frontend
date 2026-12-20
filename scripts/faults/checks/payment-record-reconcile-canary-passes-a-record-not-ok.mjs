/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: the canary passes when the record state is not ok',
  file: 'src/canary/canary.ts',
  edit: {
    from: `status.state !== 'ok'`,
    to: `status.state !== 'ok' && false`,
  },
  command: 'test:unit -- tests/unit/canary.test.ts',
};

export default fault;
