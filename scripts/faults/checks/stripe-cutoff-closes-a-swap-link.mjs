const fault = {
  kind: 'command',
  name: 'stripe sync: the scheduled run closes a swap link',
  file: 'src/stripe/plan.ts',
  edit: {
    from: 'return action.swap === true ? undefined : action;',
    to: 'return action;',
  },
  command: 'test:unit -- tests/unit/stripe-fence.test.ts',
};

export default fault;
