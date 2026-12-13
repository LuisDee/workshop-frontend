export default {
  name: 'test',
  script: 'test',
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
