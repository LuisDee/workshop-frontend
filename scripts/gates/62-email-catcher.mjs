export default {
  name: 'email-catcher',
  script: 'test:email',
  setup: 'mailpit',
  reads: [
    'src/email/**',
    'src/record/**',
    'src/scheduled.ts',
    'src/lib/**',
    'src/content/**',
    'migrations/**',
    'tests/email/**',
    'tests/unit/support/**',
    'scripts/lib/mailpit.mjs',
  ],
};
