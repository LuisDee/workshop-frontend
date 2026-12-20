/** @type {import('../sabotage.mjs').Patch} */
export default {
  name: 'hidden-until-script',
  why: 'AGENTS rule 7: content only a script can reveal. Expect tests/e2e/motion.spec.ts "javascript off" to fail.',
  edits: [
    {
      file: 'src/styles/e4.css',
      from: '.copy h2 {\n  font: 400 clamp(34px, 9vw, 48px) / 0.95 var(--display);\n',
      to: 'html:not(.ready) .copy h2 {\n  visibility: hidden;\n}\n.copy h2 {\n  font: 400 clamp(34px, 9vw, 48px) / 0.95 var(--display);\n',
    },
    {
      file: 'src/motion/index.ts',
      from: 'gsap.registerPlugin(ScrollTrigger);\n',
      to: "gsap.registerPlugin(ScrollTrigger);\ndocument.documentElement.classList.add('ready');\n",
    },
  ],
};
