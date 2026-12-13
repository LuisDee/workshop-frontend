/** @type {import('../../lib/fault-registry.mjs').PlaywrightFault} */
const fault = {
  kind: 'playwright',
  name: 'e2e: buy link hidden until the motion script loads',
  changes: [
    {
      file: 'src/pages/index.astro',
      edit: {
        from: "  <script>\n    import '../motion/index';",
        to: "  <style is:global>\n    .js:not([data-motion-ready]) [data-testid='buy-link'] { visibility: hidden; }\n  </style>\n  <script>\n    document.documentElement.classList.add('js');\n  </script>\n  <script>\n    import '../motion/index';\n    document.documentElement.dataset.motionReady = '';",
      },
    },
  ],
  spec: 'tests/e2e/failure-drills.spec.ts',
  project: 'offline-desktop',
  grep: 'gsap blocked',
  fails: ['gsap blocked: the buy link, the content and the scroll survive'],
};

export default fault;
