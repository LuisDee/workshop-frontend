const fault = {
  kind: 'command',
  name: 'capacity proof: scratch sync touches a real promo code',
  file: 'src/capacity/proof.ts',
  edit: {
    from: '        return action.active ? `promotion code ${action.promo.id}` : DROP;\n',
    to: '        return ALLOW;\n',
  },
  command: 'test:unit -- tests/unit/capacity-proof.test.ts',
};

export default fault;
