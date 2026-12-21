const fault = {
  kind: 'command',
  name: 'stripe sync: failed link swap is not restored',
  file: 'src/stripe/apply.ts',
  edit: {
    from: 'for (const id of [...ids].reverse()) {',
    to: 'for (const id of [...ids].reverse().slice(0, 0)) {',
  },
  command: 'test:unit -- tests/unit/stripe-restore-links.test.ts',
};

export default fault;
