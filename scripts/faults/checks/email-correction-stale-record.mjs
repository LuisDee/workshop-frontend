const fault = {
  kind: 'command',
  name: 'email: correction decided from the record read before its claim',
  file: 'src/email/drain.ts',
  edit: {
    from: '? await deps.ledger.all()',
    to: '? await loadRows(run)',
  },
  command: 'test:unit -- tests/unit/email-correction.test.ts',
};

export default fault;
