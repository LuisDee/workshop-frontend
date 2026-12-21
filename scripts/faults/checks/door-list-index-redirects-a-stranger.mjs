const fault = {
  kind: 'command',
  name: 'door list: index redirects a stranger',
  file: 'src/admin/door-list-handler.ts',
  edit: {
    from: "  if (locked.kind === 'refuse') return locked;\n  return { kind: 'redirect'",
    to: "  return { kind: 'redirect'",
  },
  command: 'test:unit -- tests/unit/door-list-index.test.ts',
};

export default fault;
