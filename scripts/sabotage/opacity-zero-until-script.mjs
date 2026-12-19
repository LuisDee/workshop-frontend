/** @type {import('../sabotage.mjs').Patch} */
export default {
  name: 'opacity-zero-until-script',
  why: 'AGENTS rule 7: content that only a script can reveal. The heading is in the page but transparent. Expect tests/e2e/motion.spec.ts "javascript off" to fail.',
  edits: [
    {
      file: 'src/styles/e4.css',
      from: '.copy h2 {\n  font: 400 clamp(34px, 9vw, 48px) / 0.95 var(--display);\n',
      to: 'html:not(.ready) .copy h2 {\n  opacity: 0;\n}\n.copy h2 {\n  font: 400 clamp(34px, 9vw, 48px) / 0.95 var(--display);\n',
    },
    {
      file: 'src/motion/index.ts',
      from: 'gsap.registerPlugin(ScrollTrigger);\n',
      to: "gsap.registerPlugin(ScrollTrigger);\ndocument.documentElement.classList.add('ready');\n",
    },
  ],
};
