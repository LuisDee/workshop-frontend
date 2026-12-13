/** @type {import('../sabotage.mjs').Patch} */
export default {
  name: 'missing-host-link',
  why: 'Task 5.6: a host link that is not rendered. Expect tests/e2e/contact.spec.ts to fail.',
  edits: [
    {
      file: 'src/components/Contact.astro',
      from: '{hosts.map((host): astroHTML.JSX.Element => (',
      to: '{hosts.slice(1).map((host): astroHTML.JSX.Element => (',
    },
  ],
};
