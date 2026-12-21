export default {
  name: 'test',
  script: 'test:gate',
  withoutBrowser: 'test:unit',
  setup: 'playwright ffmpeg',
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
