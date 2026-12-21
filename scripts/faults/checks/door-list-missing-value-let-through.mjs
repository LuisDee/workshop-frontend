const fault = {
  kind: 'command',
  name: 'door list: missing value let through',
  file: 'src/admin/door-list-handler.ts',
  edit: {
    from: "if (config === null) return refuse('not-configured');",
    to: "if (config === null) return { kind: 'list', view: buildDoorList(await deps.readRows(), deps.workshop) };",
  },
  command: 'test:unit -- tests/unit/door-list-lock.test.ts',
};

export default fault;
