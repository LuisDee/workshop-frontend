export default {
  name: 'check-the-checks-mutants-1',
  script: 'check:checks:mutants:1',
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
