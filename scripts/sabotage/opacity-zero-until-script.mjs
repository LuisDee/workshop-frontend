/** @type {import('../sabotage.mjs').Patch} */
export default {
  name: 'opacity-zero-until-script',
  why: 'AGENTS rule 7: content that only a script can reveal. The heading is in the page but transparent. Expect tests/e2e/motion.spec.ts "javascript off" to fail.',
  edits: [
    {
      file: 'src/styles/film.css',
      from: '.expect h2 {\n  font-size: clamp(2.75rem, 11vw, 3.5rem);\n',
      to: 'html:not(.ready) .expect h2 {\n  opacity: 0;\n}\n.expect h2 {\n  font-size: clamp(2.75rem, 11vw, 3.5rem);\n',
    },
    {
      file: 'src/motion/index.ts',
      from: 'gsap.registerPlugin(ScrollTrigger);\n',
      to: "gsap.registerPlugin(ScrollTrigger);\ndocument.documentElement.classList.add('ready');\n",
    },
  ],
};
