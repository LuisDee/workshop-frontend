export default {
  name: 'check-the-checks-mutants-2',
  script: 'check:checks:mutants:2',
  setup: 'playwright',
  nightly: true,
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
