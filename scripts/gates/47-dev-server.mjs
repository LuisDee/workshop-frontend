export default {
  name: 'dev-server',
  script: 'check:dev',
  reads: [
    'src/**',
    'public/**',
    'migrations/**',
    'scripts/check-dev-server.mjs',
  ],
};
