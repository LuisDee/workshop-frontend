const fault = {
  kind: 'command',
  name: 'capacity proof: snapshot ignores the link count',
  file: 'src/capacity/proof.ts',
  edit: {
    from: '        limit: l.limit,\n        count: l.count,\n',
    to: '        limit: l.limit,\n        count: 0,\n',
  },
  command: 'test:unit -- tests/unit/capacity-proof.test.ts',
};

export default fault;
