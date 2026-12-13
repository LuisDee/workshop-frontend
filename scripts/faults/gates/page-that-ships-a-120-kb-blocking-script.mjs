import { put, replaceIn, BLOAT_FILE, BLOAT } from '../../lib/gate-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').GateFault} */
const fault = {
  name: 'page that ships a 120 KB blocking script',
  command: 'lighthouse',
  solo: true,
  env: { LHCI_PORT: '4401' },
  seed: async (dir) => {
    await put(dir, BLOAT_FILE, BLOAT);
    await replaceIn(
      dir,
      'src/layouts/Layout.astro',
      '</head>',
      '<script is:inline src="/seeded-bloat.js"></script>\n  </head>',
    );
  },
};

export default fault;
