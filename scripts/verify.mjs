import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { runInScratchTmp } from './scratch-tmp.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const { status } = await runInScratchTmp(
  process.execPath,
  [path.join(here, 'verify-gates.mjs')],
  { root },
);
process.exit(status);
