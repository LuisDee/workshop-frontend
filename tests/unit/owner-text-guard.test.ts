import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');
const nodeBin = path.dirname(process.execPath);

let outDir = '';
beforeAll(() => {
  outDir = mkdtempSync(path.join(tmpdir(), 'owner-text-guard-'));
});
afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
});

function build(variables: Record<string, string>) {
  const result = spawnSync('npm', ['run', 'build', '--', '--outDir', outDir], {
    cwd: root,
    encoding: 'utf8',
    env: {
      PATH: `${nodeBin}:/usr/bin:/bin`,
      HOME: homedir(),
      ...variables,
    },
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

describe('npm run build with owner text still to confirm', () => {
  test('a production build stops and names this guard next to the environment guard', () => {
    const { status, output } = build({
      APP_ENV: 'production',
      STRIPE_ACCOUNT_ID: 'acct_1Uot77PUNjop5cR2',
    });
    expect(status).not.toBe(0);
    expect(output).toContain('owner text guard');
    expect(output).toMatch(/placeholder\(s\) remain \(OWNER TO CONFIRM\) in /);
    expect(output).toContain('policies.json');
    expect(output).toContain('rule "account-pinned" broken');
  }, 120_000);

  test('a development build passes', () => {
    const { status, output } = build({ APP_ENV: 'development' });
    expect(output).not.toContain('owner text guard');
    expect(status).toBe(0);
  }, 120_000);
});
