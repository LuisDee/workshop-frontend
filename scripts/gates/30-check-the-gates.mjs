export default {
  name: 'check-the-gates',
  script: 'check:gates',
  setup: 'playwright',
  reads: [
    'src/**/*.{ts,tsx,js,mjs,cjs,astro}',
    'tests/**',
    'lab/**',
    'formal/**',
    'media/**',
    'public/**',
    '.claude/skills/**',
  ],
};
