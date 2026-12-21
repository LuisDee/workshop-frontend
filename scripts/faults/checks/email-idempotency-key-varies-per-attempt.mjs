const fault = {
  kind: 'command',
  name: 'email: idempotency key varies per attempt',
  file: 'src/email/kinds.ts',
  edit: {
    from: 'idempotencyKey: (sessionId) => `confirmation:${sessionId}`,',
    to: 'idempotencyKey: (sessionId) =>\n      `confirmation:${sessionId}:${crypto.randomUUID()}`,',
  },
  command: 'test:unit -- tests/unit/email-drain.test.ts',
};

export default fault;
