export default {
  name: 'secret-scan',
  script: 'secret-scan',
  setup: 'gitleaks',
  reads: ['**', '.*/**'],
};
