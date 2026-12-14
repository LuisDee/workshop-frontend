/** @type {import('../../lib/fault-registry.mjs').PlaywrightFault} */
const fault = {
  kind: 'playwright',
  name: 'a11y: focus trap on the buy link',
  changes: [
    {
      file: 'src/pages/index.astro',
      edit: {
        from: "    import '../motion/index';",
        to: "    import '../motion/index';\n    document.addEventListener('keydown', (event) => {\n      if (event.key !== 'Tab') return;\n      event.preventDefault();\n      document.querySelector('[data-testid=\"buy-link\"]')?.focus();\n    });",
      },
    },
  ],
  spec: 'tests/e2e/accessibility.spec.ts',
  project: 'offline-desktop',
  grep: 'the keyboard reaches the buy link',
  fails: ['the keyboard reaches the buy link'],
};

export default fault;
