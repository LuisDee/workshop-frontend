const fault = {
  kind: 'command',
  name: 'capacity proof: snapshot drops a price on another product',
  file: 'src/capacity/proof.ts',
  edit: {
    from: '.filter((p) => p.productId === real.productId || ours(p.lookupKey))',
    to: '.filter((p) => p.productId === real.productId)',
  },
  command: 'test:unit -- tests/unit/capacity-proof.test.ts',
};

export default fault;
