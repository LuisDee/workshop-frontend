/** @type {import('../../lib/fault-registry.mjs').PlaywrightFault} */
const fault = {
  kind: 'playwright',
  name: 'a11y: text colour that fails contrast',
  changes: [
    {
      file: 'src/pages/index.astro',
      edit: {
        from: '<p>This page is a placeholder while the site is built.</p>',
        to: '<p class="faint">This page is a placeholder while the site is built.</p>',
      },
    },
    {
      file: 'src/pages/index.astro',
      edit: {
        from: '    .sample__bar {',
        to: '    .faint {\n      color: #bbb;\n    }\n    .sample__bar {',
      },
    },
  ],
  spec: 'tests/e2e/accessibility.spec.ts',
  project: 'offline-desktop',
  grep: 'accessibility violations .index.html',
  fails: ['has no accessibility violations (index.html)'],
};

export default fault;
