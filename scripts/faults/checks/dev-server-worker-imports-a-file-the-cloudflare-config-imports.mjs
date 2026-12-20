/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'dev server: the Worker imports a file the Cloudflare config imports',
  file: 'src/scheduled.ts',
  edit: {
    from: "import { runReconcileFromEnv } from './record/scheduled';",
    to: "import { runReconcileFromEnv } from './record/scheduled';\nimport { RECONCILE_CRON as SHARED_WITH_THE_CONFIG } from './record/cron';\nexport const sharedWithTheConfig = SHARED_WITH_THE_CONFIG;",
  },
  command: 'check:dev',
};

export default fault;
