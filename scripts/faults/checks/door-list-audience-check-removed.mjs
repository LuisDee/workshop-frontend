const fault = {
  kind: 'command',
  name: 'door list: audience check removed',
  file: 'src/admin/access-verify.ts',
  edit: {
    from: '      audience: config.audience,\n',
    to: '',
  },
  command: 'test:unit -- tests/unit/door-list-lock.test.ts',
};

export default fault;
