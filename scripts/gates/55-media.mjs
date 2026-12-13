export default {
  name: 'media',
  script: 'media:check',
  setup: 'ffmpeg',
  reads: ['media/**', 'public/**'],
};
