export default {
  name: 'lighthouse',
  script: 'lighthouse',
  withoutBrowser: 'skip',
  setup: 'chromium',
  reads: [
    'src/**',
    'public/**',
    'media/**',
    'lighthouserc.json',
    'scripts/lighthouse.mjs',
  ],
};
