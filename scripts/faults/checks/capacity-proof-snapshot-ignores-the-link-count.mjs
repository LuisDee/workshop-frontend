const fault = {
  kind: 'command',
  name: 'capacity proof: snapshot ignores the link count',
  file: 'src/capacity/proof.ts',
  edit: {
    from: '      .filter((l) => l.metadata.workshop === real.lookupKey)\n      .sort(byId),',
    to: '      .filter((l) => l.metadata.workshop === real.lookupKey)\n      .map((l) => ({ ...l, count: 0 }))\n      .sort(byId),',
  },
  command: 'test:unit -- tests/unit/capacity-proof.test.ts',
};

export default fault;
