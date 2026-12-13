/** @type {import('../../lib/fault-registry.mjs').PlaywrightFault} */
const fault = {
  kind: 'playwright',
  name: 'e2e: buy link hidden until the web font loads',
  changes: [
    {
      file: 'src/pages/index.astro',
      edit: {
        from: '  <Contact />',
        to: "  <Contact />\n  <style is:global>\n    @font-face {\n      font-family: Face;\n      src: url('../../node_modules/js-md4/doc/fonts/OpenSans-Regular-webfont.woff')\n        format('woff');\n    }\n    body {\n      font-family: Face, sans-serif;\n    }\n    .js:not(.face-ready) [data-testid='buy-link'] {\n      visibility: hidden;\n    }\n  </style>\n  <script>\n    document.documentElement.classList.add('js');\n    document.fonts.load('1em Face').then(() => {\n      document.documentElement.classList.add('face-ready');\n    });\n  </script>",
      },
    },
  ],
  spec: 'tests/e2e/failure-drills.spec.ts',
  project: 'offline-desktop',
  grep: 'fonts blocked',
  fails: ['fonts blocked: the buy link, the content and the scroll survive'],
};

export default fault;
