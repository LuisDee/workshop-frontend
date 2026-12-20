const fault = {
  kind: 'command',
  name: 'email: notice sent twice',
  file: 'src/email/kinds.ts',
  edit: {
    from: 'idempotencyKey: (sessionId) => `organiser-notice:${sessionId}`,',
    to: 'idempotencyKey: (sessionId) =>\n      `organiser-notice:${sessionId}:${crypto.randomUUID()}`,',
  },
  command: 'test:unit -- tests/unit/email-drain.test.ts',
};

export default fault;
