/** @type {import('../../lib/fault-registry.mjs').PlaywrightFault} */
const fault = {
  kind: 'playwright',
  name: 'e2e: buy link that only a script can point',
  changes: [
    {
      file: 'src/pages/index.astro',
      edit: {
        from: '<a data-testid="buy-link" href={buyHref}>',
        to: '<a data-testid="buy-link" data-href={buyHref}>',
      },
    },
    {
      file: 'src/pages/index.astro',
      edit: {
        from: "  <script>\n    import '../motion/index';",
        to: "  <script is:inline>\n    const link = document.querySelector('[data-testid=\"buy-link\"]');\n    link.href = link.dataset.href;\n  </script>\n  <script>\n    import '../motion/index';",
      },
    },
  ],
  spec: 'tests/e2e/buy-flow.spec.ts',
  project: 'offline-desktop',
  grep: 'with JavaScript off',
  fails: ['pressing the link reaches checkout'],
};

export default fault;
