export default {
  name: 'check-the-checks-mutants-1',
  script: 'check:checks:mutants:1',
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
