export default {
  name: 'check-the-checks-mutants-2',
  script: 'check:checks:mutants:2',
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
