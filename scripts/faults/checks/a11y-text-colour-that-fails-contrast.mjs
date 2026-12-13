/** @type {import('../../lib/fault-registry.mjs').PlaywrightFault} */
const fault = {
  kind: 'playwright',
  name: 'a11y: text colour that fails contrast',
  changes: [
    {
      file: 'src/pages/index.astro',
      edit: {
        from: '  <Contact />',
        to: '  <p class="faint">Pale text on white.</p>\n  <style is:global>\n    .faint {\n      position: relative;\n      z-index: 99;\n      padding: 8px;\n      color: #bbb;\n      background: #fff;\n    }\n  </style>\n  <Contact />',
      },
    },
  ],
  spec: 'tests/e2e/accessibility.spec.ts',
  project: 'offline-desktop',
  grep: 'accessibility violations .index.html',
  fails: ['has no accessibility violations (index.html)'],
};

export default fault;
