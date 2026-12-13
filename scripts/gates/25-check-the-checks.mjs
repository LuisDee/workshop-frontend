export default {
  name: 'check-the-checks',
  script: 'check:checks:core',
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
