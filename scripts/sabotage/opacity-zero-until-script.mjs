/** @type {import('../sabotage.mjs').Patch} */
export default {
  name: 'opacity-zero-until-script',
  why: 'AGENTS rule 7: content that only a script can reveal. The card is in the page but transparent. Expect tests/e2e/motion.spec.ts "javascript off" to fail.',
  edits: [
    {
      file: 'src/pages/index.astro',
      from: '      .sample__card {\n',
      to: '      html:not(.ready) .sample__card {\n        opacity: 0;\n      }\n      .sample__card {\n',
    },
    {
      file: 'src/motion/index.ts',
      from: 'gsap.registerPlugin(ScrollTrigger);\n',
      to: "gsap.registerPlugin(ScrollTrigger);\ndocument.documentElement.classList.add('ready');\n",
    },
  ],
};
