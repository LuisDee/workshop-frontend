export default {
  name: 'sabotage',
  script: 'sabotage',
  withoutBrowser: 'skip',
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
