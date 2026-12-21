import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

const text = readFileSync('.github/workflows/go-live.yml', 'utf8');

interface Step {
  uses?: string;
  run?: string;
  name?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
}
const workflow = parse(text) as {
  on: Record<string, { inputs?: Record<string, Record<string, unknown>> }>;
  permissions: Record<string, string>;
  concurrency: Record<string, unknown>;
  jobs: Record<
    string,
    { if: string; environment: string; steps: Step[]; 'runs-on': string }
  >;
};
const job = workflow.jobs.deploy;
if (job === undefined) throw new Error('go-live.yml has no deploy job');
const steps = job.steps;

describe('the Go live workflow', () => {
  it('starts only by hand, with a typed phrase and two choices', () => {
    expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch']);
    const inputs = workflow.on.workflow_dispatch?.inputs ?? {};
    expect(Object.keys(inputs)).toEqual(['confirm', 'sales', 'endpoint']);
    expect(inputs.sales).toMatchObject({
      type: 'choice',
      default: 'closed',
      options: ['closed', 'open'],
    });
    expect(inputs.endpoint).toMatchObject({
      type: 'choice',
      default: 'keep',
      options: ['keep', 'create', 'recreate'],
    });
  });

  it('has one job, in the live environment, for the owner on main with the phrase typed', () => {
    expect(Object.keys(workflow.jobs)).toEqual(['deploy']);
    expect(job.environment).toBe('live');
    expect(job.if).toBe(
      "${{ inputs.confirm == 'put the real site up' && github.actor == 'LuisDee' && github.triggering_actor == 'LuisDee' && github.ref == 'refs/heads/main' }}",
    );
  });

  it('can read the repository and nothing else', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' });
  });

  it('never cancels a run that is under way', () => {
    expect(workflow.concurrency).toEqual({
      group: 'go-live',
      'cancel-in-progress': false,
    });
  });

  it('pins every action to a commit and keeps no git credentials', () => {
    const used = steps.flatMap((step) => (step.uses ? [step] : []));
    expect(used.map((step) => step.uses?.split('@')[0])).toEqual([
      'actions/checkout',
      'actions/setup-node',
    ]);
    for (const step of used) {
      expect(step.uses).toMatch(/@[0-9a-f]{40}$/);
    }
    expect(used[0]?.with).toEqual({ 'persist-credentials': false });
  });

  it('checks the live links against the workshop file before it deploys', () => {
    const runs = steps.flatMap((step) => (step.run ? [step.run] : []));
    expect(runs).toEqual([
      'npm ci',
      'npm run stripe:verify -- --live',
      'npm run go-live',
    ]);
  });

  it('gives the live key only to the check and the deploy, and the Cloudflare token only to the deploy', () => {
    const [, , install, verify, deploy] = steps;
    expect(install?.env).toBeUndefined();
    expect(verify?.env).toEqual({
      APP_ENV: 'production',
      STRIPE_SECRET_KEY: '${{ secrets.STRIPE_LIVE_WORKER_KEY }}',
    });
    expect(deploy?.env).toEqual({
      CLOUDFLARE_ACCOUNT_ID: '${{ vars.CLOUDFLARE_ACCOUNT_ID }}',
      CLOUDFLARE_API_TOKEN: '${{ secrets.CLOUDFLARE_API_TOKEN }}',
      GO_LIVE_ENDPOINT: '${{ inputs.endpoint }}',
      GO_LIVE_SALES: '${{ inputs.sales }}',
      STRIPE_SECRET_KEY: '${{ secrets.STRIPE_LIVE_WORKER_KEY }}',
    });
  });

  it('puts no input or secret into a command line', () => {
    for (const step of steps) {
      expect(step.run ?? '').not.toContain('${{');
    }
  });

  it('keeps nothing after the run: no cache, no artifact, no other secret', () => {
    expect(text).not.toMatch(/actions\/cache|upload-artifact|cache:/);
    const secrets = [...text.matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1]);
    expect([...new Set(secrets)].sort()).toEqual([
      'CLOUDFLARE_API_TOKEN',
      'STRIPE_LIVE_WORKER_KEY',
    ]);
  });
});
