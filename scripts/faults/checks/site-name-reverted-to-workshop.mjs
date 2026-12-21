const fault = {
  kind: 'command',
  name: 'site: name reverted to Workshop',
  file: 'src/content/site.json',
  edit: {
    from: '"name": "Steph x Deja"',
    to: '"name": "Workshop"',
  },
  command: 'test:unit -- tests/unit/seo-build.test.ts -t tab',
};

export default fault;
