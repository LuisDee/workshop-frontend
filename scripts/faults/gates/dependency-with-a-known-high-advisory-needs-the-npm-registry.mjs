import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { put, parseLock } from '../../lib/gate-seeds.mjs';

/** @type {import('../../lib/fault-registry.mjs').GateFault} */
const fault = {
  name: 'dependency with a known high advisory (needs the npm registry)',
  command: 'audit',
  seed: async (dir) => {
    const lock = await readFile(path.join(dir, 'package-lock.json'), 'utf8');
    const parsed = parseLock(lock);
    const entry = parsed.packages['node_modules/lodash'];
    if (entry === undefined) throw new Error('lodash is not in the lock');
    Object.assign(entry, {
      version: '4.17.20',
      resolved: 'https://registry.npmjs.org/lodash/-/lodash-4.17.20.tgz',
      integrity:
        'sha512-PlhdFcillOINfeV7Ni6oF1TAEayyZBoZ8bcshTHqOYJYlrqzRK5hagpagky5o4HfCzzd1TRkXPMFq6cKk9rGmA==',
    });
    await put(dir, 'package-lock.json', JSON.stringify(parsed, null, 2));
  },
};

export default fault;
