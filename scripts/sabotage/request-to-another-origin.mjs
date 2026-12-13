/** @type {import('../sabotage.mjs').Patch} */
export default {
  name: 'request-to-another-origin',
  why: 'The page must stay offline in tests. Expect the blockExternal fixture in tests/e2e/fixtures.ts to fail every page test.',
  edits: [
    {
      file: 'src/pages/index.astro',
      from: '    <title>{workshop.title}</title>\n',
      to: '    <title>{workshop.title}</title>\n    <link rel="stylesheet" href="https://fonts.example.net/seeded.css" />\n',
    },
  ],
};
