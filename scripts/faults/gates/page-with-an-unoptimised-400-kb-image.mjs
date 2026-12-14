import { copyFile, appendFile } from 'node:fs/promises';
import path from 'node:path';
import {
  RAW_IMAGE_FILE,
  RAW_IMAGE_TRAILING_BYTES,
  replaceIn,
} from '../../lib/gate-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').GateFault} */
const fault = {
  name: 'page with an unoptimised 400 KB image',
  command: 'lighthouse',
  solo: true,
  env: { LHCI_PORT: '4402' },
  seed: async (dir) => {
    const target = path.join(dir, RAW_IMAGE_FILE);
    await copyFile(path.join(dir, 'media/stills/mixkit-40369.jpg'), target);
    await appendFile(target, Buffer.alloc(RAW_IMAGE_TRAILING_BYTES));
    await replaceIn(
      dir,
      'src/layouts/Layout.astro',
      '</body>',
      '<img src="/seeded-raw.jpg" alt="" width="40" height="40" /></body>',
    );
  },
};

export default fault;
