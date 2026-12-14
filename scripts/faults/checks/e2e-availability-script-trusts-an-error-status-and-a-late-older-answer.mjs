/** @type {import('../../lib/fault-registry.mjs').PlaywrightFault} */
const fault = {
  kind: 'playwright',
  name: 'e2e: availability script trusts an error status and a late older answer',
  changes: [
    {
      file: 'src/availability/client.ts',
      edit: {
        from: 'if (!response.ok) return failed(`answered ${String(response.status)}`);',
        to: '',
      },
    },
    {
      file: 'src/availability/client.ts',
      edit: { from: 'if (mine !== latest) return;', to: '' },
    },
  ],
  spec: 'tests/e2e/buy-flow.spec.ts',
  project: 'offline-desktop',
  grep: 'the availability line follows',
  fails: [
    'an error status with a valid-looking body is still limited places',
    'an older answer that arrives late does not replace a newer one',
  ],
};

export default fault;
