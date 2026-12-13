/** @type {import('../../lib/fault-registry.mjs').PlaywrightFault} */
const fault = {
  kind: 'playwright',
  name: 'a11y: contact link with no accessible name',
  changes: [
    {
      file: 'src/components/Contact.astro',
      edit: {
        from: '<a href={email}>{emailLabel}</a>',
        to: '<a href={email}></a>',
      },
    },
  ],
  spec: 'tests/e2e/accessibility.spec.ts',
  project: 'offline-desktop',
  grep: 'accessibility violations .index.html',
  fails: ['has no accessibility violations (index.html)'],
};

export default fault;
