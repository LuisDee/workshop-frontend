export default {
  name: 'check-the-phones',
  script: 'check:phones',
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
