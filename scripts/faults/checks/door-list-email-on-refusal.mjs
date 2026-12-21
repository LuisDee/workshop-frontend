const fault = {
  kind: 'command',
  name: 'door list: email shown on a refusal',
  file: 'src/admin/door-list-handler.ts',
  edit: {
    from: 'if (!access.ok) return refuse(access.reason);',
    to: "if (!access.ok) return { kind: 'list', view: buildDoorList(await deps.readRows(), deps.workshop()) };",
  },
  command: 'test:unit -- tests/unit/door-list-lock.test.ts',
};

export default fault;
