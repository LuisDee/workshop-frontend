export default {
  name: 'check-the-checks-commands',
  script: 'check:checks:commands',
  setup: 'playwright',
  reads: [
    'src/**/*.{ts,tsx,js,mjs,cjs,astro}',
    'src/content/workshops/*',
    'tests/**',
    'lab/**',
    'formal/**',
    'media/**',
    'public/**',
    '.claude/skills/**',
  ],
};
