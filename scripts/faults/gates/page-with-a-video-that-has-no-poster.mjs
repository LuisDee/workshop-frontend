import { put, replaceIn, SEEDED_VIDEO_FILE } from '../../lib/gate-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').GateFault} */
const fault = {
  name: 'page with a video that has no poster',
  command: 'lighthouse',
  solo: true,
  env: { LHCI_PORT: '4403' },
  seed: async (dir) => {
    await put(dir, SEEDED_VIDEO_FILE, 'tiny');
    await replaceIn(
      dir,
      'src/layouts/Layout.astro',
      '</body>',
      '<video src="/seeded.mp4" muted width="40" height="40"></video></body>',
    );
  },
};

export default fault;
