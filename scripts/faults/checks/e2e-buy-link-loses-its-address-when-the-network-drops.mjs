/** @type {import('../../lib/fault-registry.mjs').PlaywrightFault} */
const fault = {
  kind: 'playwright',
  name: 'e2e: buy link loses its address when the network drops',
  changes: [
    {
      file: 'src/pages/index.astro',
      edit: {
        from: "  <script>\n    import '../motion/index';",
        to: "  <script>\n    const link = document.querySelector(\"[data-testid='buy-link']\");\n    const href = link.getAttribute('href');\n    const sync = () => {\n      if (navigator.onLine) link.setAttribute('href', href);\n      else link.removeAttribute('href');\n    };\n    window.addEventListener('online', sync);\n    window.addEventListener('offline', sync);\n  </script>\n  <script>\n    import '../motion/index';",
      },
    },
  ],
  spec: 'tests/e2e/failure-drills.spec.ts',
  project: 'offline-desktop',
  grep: 'offline after load',
  fails: [
    'offline after load: the buy link, the content and the scroll survive',
  ],
};

export default fault;
