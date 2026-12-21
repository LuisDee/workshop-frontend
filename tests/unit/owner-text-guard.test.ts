import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { copySite, editJson } from './support/build-copy';

const nodeBin = path.dirname(process.execPath);
const PRODUCTION = {
  APP_ENV: 'production',
  STRIPE_ACCOUNT_ID: 'acct_1Uot77PUNjop5cR2',
};

const copies: string[] = [];
afterAll(() => {
  for (const dir of copies) rmSync(dir, { recursive: true, force: true });
});

function build(
  variables: Record<string, string>,
  edit?: (dir: string) => void,
) {
  const dir = copySite(edit);
  copies.push(dir);
  const result = spawnSync(
    'npm',
    ['run', 'build', '--', '--outDir', path.join(dir, 'out')],
    {
      cwd: dir,
      encoding: 'utf8',
      env: {
        PATH: `${nodeBin}:/usr/bin:/bin`,
        HOME: homedir(),
        ...variables,
      },
    },
  );
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

function withdrawApproval(id: string) {
  return (dir: string) => {
    editJson(path.join(dir, 'src/content/policies.json'), (policies) => {
      const documents = policies.documents as {
        id: string;
        approved: boolean;
      }[];
      const document = documents.find((entry) => entry.id === id);
      if (!document) throw new Error(`no document ${id}`);
      document.approved = false;
    });
  };
}

describe('npm run build and the owner text guard', () => {
  test('a production build stops on one unapproved document and names it next to the environment guard', () => {
    const { status, output } = build(PRODUCTION, withdrawApproval('privacy'));
    expect(status).not.toBe(0);
    expect(output).toContain(
      'owner text guard: 1 placeholder(s) remain (OWNER TO CONFIRM) in policies.json (privacy)',
    );
    expect(output).toContain('rule "account-pinned" broken');
  }, 120_000);

  test('a production build of the text the owner approved does not name this guard', () => {
    const { status, output } = build(PRODUCTION);
    expect(output).not.toContain('owner text guard');
    expect(output).toContain('rule "account-pinned" broken');
    expect(status).not.toBe(0);
  }, 120_000);

  test('a development build passes with a document unapproved', () => {
    const { status, output } = build(
      { APP_ENV: 'development' },
      withdrawApproval('refund'),
    );
    expect(output).not.toContain('owner text guard');
    expect(status).toBe(0);
  }, 120_000);
});
