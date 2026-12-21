import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');

describe('stripe:endpoint plain-file store', () => {
  it('refuses a store file outside the GitHub go-live job', () => {
    const result = spawnSync(
      'node',
      ['scripts/stripe-endpoint.mjs', '--check'],
      {
        cwd: root,
        encoding: 'utf8',
        env: {
          PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`,
          STRIPE_ENDPOINT_STORE_FILE: path.join(root, 'never-written'),
          GITHUB_ACTIONS: '',
        },
      },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'STRIPE_ENDPOINT_STORE_FILE is honoured only inside the GitHub go-live job',
    );
  });
});
