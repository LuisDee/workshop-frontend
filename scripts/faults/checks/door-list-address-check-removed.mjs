const fault = {
  kind: 'command',
  name: 'door list: address check removed',
  file: 'src/admin/access-verify.ts',
  edit: {
    from: 'if (!config.allowedEmails.includes(email.toLowerCase())) {',
    to: 'if (config.allowedEmails.length < 0) {',
  },
  command: 'test:unit -- tests/unit/door-list-lock.test.ts',
};

export default fault;
