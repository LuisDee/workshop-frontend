/** @type {import('../../lib/fault-registry.mjs').PlaywrightFault} */
const fault = {
  kind: 'playwright',
  name: 'e2e: buy link hidden when the page loads slowly, chromium throttle',
  changes: [
    {
      file: 'src/pages/index.astro',
      edit: {
        from: "  <script>\n    import '../motion/index';",
        to: "  <script>\n    const slow = () => {\n      if (performance.now() > 1000) {\n        document.querySelector(\"[data-testid='buy-link']\").style.display = 'none';\n      }\n    };\n    if (document.readyState === 'complete') slow();\n    else window.addEventListener('load', slow);\n  </script>\n  <script>\n    import '../motion/index';",
      },
    },
  ],
  spec: 'tests/e2e/failure-drills.spec.ts',
  project: 'offline-desktop',
  grep: 'chromium throttle',
  fails: [
    'slow 3G, chromium throttle at 1.6 Mbps and 750 ms: the buy link, the content and the scroll survive',
  ],
};

export default fault;
