/** @type {import('../sabotage.mjs').Patch} */
export default {
  name: 'hidden-until-script',
  why: 'AGENTS rule 7: content only a script can reveal. Expect tests/e2e/motion.spec.ts "javascript off" to fail.',
  edits: [
    {
      file: 'src/styles/film.css',
      from: '.expect h2 {\n  font-size: clamp(2.75rem, 11vw, 3.5rem);\n',
      to: 'html:not(.ready) .expect h2 {\n  visibility: hidden;\n}\n.expect h2 {\n  font-size: clamp(2.75rem, 11vw, 3.5rem);\n',
    },
    {
      file: 'src/motion/index.ts',
      from: 'gsap.registerPlugin(ScrollTrigger);\n',
      to: "gsap.registerPlugin(ScrollTrigger);\ndocument.documentElement.classList.add('ready');\n",
    },
  ],
};
