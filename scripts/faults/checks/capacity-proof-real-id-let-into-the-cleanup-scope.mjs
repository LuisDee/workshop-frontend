const fault = {
  kind: 'command',
  name: 'capacity proof: real id let into the cleanup scope',
  file: 'src/capacity/proof.ts',
  edit: {
    from: '  if (touched !== undefined) {\n',
    to: '  if (touched === null) {\n',
  },
  command: 'test:unit -- tests/unit/capacity-proof.test.ts',
};

export default fault;
