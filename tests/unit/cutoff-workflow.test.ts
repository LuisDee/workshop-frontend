import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

const file = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../.github/workflows/cutoff-sync.yml',
);
const text = readFileSync(file, 'utf8');

interface Step {
  uses?: string;
  run?: string;
}
interface Workflow {
  on: {
    schedule?: { cron: string }[];
    workflow_dispatch?: unknown;
  };
  permissions: Record<string, string>;
  jobs: Record<
    string,
    { env?: Record<string, string>; steps: Step[]; 'timeout-minutes'?: number }
  >;
}
const workflow = parse(text) as Workflow;
const job = Object.values(workflow.jobs)[0];

describe('the cut-off sync workflow', () => {
  it('runs on a schedule that never lands on minute 0, and by hand', () => {
    const crons = workflow.on.schedule?.map((s) => s.cron) ?? [];
    expect(crons.length).toBeGreaterThan(0);
    for (const cron of crons) {
      const minutes = cron.split(' ')[0]?.split(',') ?? [];
      expect(minutes.length).toBeGreaterThanOrEqual(6);
      expect(minutes).not.toContain('0');
      expect(minutes).not.toContain('*');
    }
    expect('workflow_dispatch' in workflow.on).toBe(true);
  });

  it('can only read the repository', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' });
  });

  it('takes the Stripe key from a secret and never holds a key', () => {
    expect(job?.env?.STRIPE_SECRET_KEY).toBe(
      '${{ secrets.STRIPE_SECRET_KEY }}',
    );
    expect(text).not.toMatch(/\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]/);
  });

  it('sets an app environment the env guard accepts', () => {
    expect(['development', 'preview']).toContain(job?.env?.APP_ENV);
  });

  it('pins every action by commit sha', () => {
    const uses = (job?.steps ?? []).flatMap((s) => (s.uses ? [s.uses] : []));
    expect(uses.length).toBeGreaterThan(0);
    for (const action of uses) expect(action).toMatch(/@[0-9a-f]{40}$/);
  });

  it('applies the sync, then verifies, then builds, and any failure stops the job', () => {
    const steps = job?.steps ?? [];
    const at = (command: string) =>
      steps.findIndex((s) => s.run?.trim() === command);
    const sync = at('npm run stripe:sync -- --apply');
    const verify = at('npm run stripe:verify');
    const build = at('npm run build');
    expect(sync).toBeGreaterThan(at('npm ci'));
    expect(verify).toBeGreaterThan(sync);
    expect(build).toBeGreaterThan(verify);
    for (const step of steps) {
      expect(JSON.stringify(step)).not.toContain('continue-on-error');
      expect(step.run ?? '').not.toMatch(/\|\|\s*true/);
    }
  });
});
