const fault = {
  kind: 'command',
  name: 'email: correction sent to an address a newer edit replaced',
  file: 'src/email/drain.ts',
  edit: {
    from: 'superseded(rows, row, intent.address)',
    to: 'superseded(rows, row, intent.address) && false',
  },
  command: 'test:unit -- tests/unit/email-correction-stories.test.ts',
};

export default fault;
