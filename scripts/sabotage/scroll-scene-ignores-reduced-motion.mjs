/** @type {import('../sabotage.mjs').Patch} */
export default {
  name: 'scroll-scene-ignores-reduced-motion',
  why: 'AGENTS rule 8: every motion has a reduced-motion version. Expect the reduced motion test in tests/e2e/motion.spec.ts to fail.',
  edits: [
    {
      file: 'src/motion/index.ts',
      from: "'(prefers-reduced-motion: no-preference)'",
      to: "'(min-width: 0px)'",
    },
  ],
};
