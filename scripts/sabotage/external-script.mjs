/** @type {import('../sabotage.mjs').Patch} */
export default {
  name: 'external-script',
  why: 'The page must stay offline in tests. A script from another origin must turn a test red.',
  edits: [
    {
      file: 'src/layouts/Layout.astro',
      from: '    <title>{title}</title>\n',
      to: '    <title>{title}</title>\n    <script src="https://cdn.example.net/seeded.js"></script>\n',
    },
  ],
};
