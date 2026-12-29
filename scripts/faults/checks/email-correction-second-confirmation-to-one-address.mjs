const fault = {
  kind: 'command',
  name: 'email: correction sends a second confirmation to the same address',
  file: 'src/email/corrections.ts',
  edit: {
    from: '!differs(change, payment) && !stoodDown(sessionId, change.eventCreated)',
    to: 'false',
  },
  command: 'test:unit -- tests/unit/email-correction.test.ts',
};

export default fault;
