/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'email: idempotency key varies per attempt',
  file: 'src/email/drain.ts',
  edit: {
    from: 'idempotencyKey: `${EMAIL_KIND}:${sessionId}`,',
    to: 'idempotencyKey: `${EMAIL_KIND}:${sessionId}:${String(state.nextSeq)}`,',
  },
  command: 'test:unit -- tests/unit/email-drain.test.ts',
};

export default fault;
