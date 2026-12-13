export default {
  name: 'check-the-gates',
  script: 'check:gates',
  setup: 'playwright',
  reads: [
    'src/**',
    'tests/**',
    'lab/**',
    'formal/**',
    'media/**',
    'public/**',
    '.claude/skills/**',
  ],
};
