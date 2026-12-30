const fault = {
  kind: 'command',
  name: 'email: correction sent for an edit that left the email alone',
  file: 'src/record/classify.ts',
  edit: {
    from: "!('email' in previous)",
    to: 'false',
  },
  command: 'test:unit -- tests/unit/email-correction.test.ts',
};

export default fault;
