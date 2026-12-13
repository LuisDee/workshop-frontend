/** @type {import('../sabotage.mjs').Patch} */
export default {
  name: 'hidden-until-script',
  why: 'AGENTS rule 7: content only a script can reveal. Expect tests/e2e/motion.spec.ts "javascript off" to fail.',
  edits: [
    {
      file: 'src/pages/index.astro',
      from: '      .sample__card {\n',
      to: '      html:not(.ready) .sample__card {\n        visibility: hidden;\n      }\n      .sample__card {\n',
    },
    {
      file: 'src/motion/index.ts',
      from: 'gsap.registerPlugin(ScrollTrigger);\n',
      to: "gsap.registerPlugin(ScrollTrigger);\ndocument.documentElement.classList.add('ready');\n",
    },
  ],
};
