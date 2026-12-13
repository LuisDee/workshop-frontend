export default {
  name: 'lighthouse',
  script: 'lighthouse',
  setup: 'chromium',
  reads: ['src/**', 'public/**', 'media/**'],
};
