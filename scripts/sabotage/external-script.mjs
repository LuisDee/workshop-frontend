/** @type {import('../sabotage.mjs').Patch} */
export default {
  name: 'external-script',
  why: 'The page must stay offline in tests. A script from another origin must turn a test red.',
  edits: [
    {
      file: 'src/pages/index.astro',
      from: '    <title>{workshop.title}</title>\n',
      to: '    <title>{workshop.title}</title>\n    <script src="https://cdn.example.net/seeded.js"></script>\n',
    },
  ],
};
