import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RULES, SECRET_NAME, brokenRules } from './live-setup-rules';

const workflows = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../.github/workflows',
);
const good = readFileSync(path.join(workflows, 'live-setup.yml'), 'utf8');

const APPLY_AT = good.indexOf('\n  apply:\n');
const SLICES = {
  top: [0, good.indexOf('\n  plan:\n')],
  plan: [good.indexOf('\n  plan:\n'), APPLY_AT],
  apply: [APPLY_AT, good.length],
} as const;

type Where = keyof typeof SLICES | 'anywhere';

/** Replace one anchor that occurs exactly once in the named part of the file. */
function without(from: string, to: string, where: Where = 'anywhere'): string {
  const [start, end] = where === 'anywhere' ? [0, good.length] : SLICES[where];
  const part = good.slice(start, end);
  expect(
    part.split(from).length - 1,
    `fixture anchor in ${where}: ${from}`,
  ).toBe(1);
  return good.slice(0, start) + part.replace(from, to) + good.slice(end);
}

describe('the live set-up workflow keeps every rule', () => {
  it.each(RULES.map((rule) => [rule.name]))('%s', (name) => {
    expect(brokenRules(good)).not.toContain(name);
  });

  it('no other workflow names the live set-up secret', () => {
    const others = readdirSync(workflows).filter(
      (file) => file !== 'live-setup.yml',
    );
    expect(others.length).toBeGreaterThan(0);
    for (const file of others) {
      expect(readFileSync(path.join(workflows, file), 'utf8')).not.toContain(
        SECRET_NAME,
      );
    }
  });

  it('holds no key of its own', () => {
    expect(good).not.toMatch(/\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]/);
  });
});

describe('the shape check refuses a workflow that breaks a rule', () => {
  const R = {
    trigger: 'its only trigger is workflow_dispatch',
    confirm: 'it has one required text input, confirm',
    jobs: 'there are exactly two jobs, plan and apply',
    condition: 'every job runs only for the confirm phrase, the owner and main',
    environment: 'every job uses the environment live',
    runner: 'every job runs on a GitHub-hosted runner and sets nothing else',
    needs: 'apply needs plan, and plan needs nothing',
    outputs: 'plan hands its digest to apply and sets no other output',
    permissions: 'permissions are contents: read and nothing else',
    concurrency: 'concurrency is set and never cancels a running job',
    artifacts: 'no artifact upload and no cache',
    pinned: 'every action is pinned by commit sha',
    secret:
      'only the five Stripe steps read the secret, each as production, and none can fail quietly',
    planOutput:
      'no step but the digest comparison reads the plan output, and it sets nothing else',
    planRuns:
      'plan runs verify (drift allowed), a dry run and the digest hand-off, in that order',
    applyRuns:
      'apply plans again, compares the digest, then syncs with --apply and verifies (must pass), in that order',
    compare:
      'apply compares the digest before its first write and gets it from the plan job',
  };
  const APPLY = 'run: npm run stripe:sync -- --live --apply --archive-strays';
  const NPM_CI = '      - run: npm ci\n';

  /** The same fault in the plan job and in the apply job. */
  const inEachJob = (
    label: string,
    build: (job: 'plan' | 'apply') => string,
    rule: string,
  ): [string, () => string, string][] =>
    (['plan', 'apply'] as const).map((job) => [
      `${label} (${job} job)`,
      () => build(job),
      rule,
    ]);

  const bad: [string, () => string, string][] = [
    [
      'an extra trigger',
      () =>
        without(
          'on:\n  workflow_dispatch:',
          'on:\n  push:\n  workflow_dispatch:',
        ),
      R.trigger,
    ],
    [
      'a confirm input that is optional',
      () => without('required: true', 'required: false'),
      R.confirm,
    ],
    ...inEachJob(
      'a missing actor check',
      (job) => without(" && github.actor == 'LuisDee'", '', job),
      R.condition,
    ),
    ...inEachJob(
      'a missing re-run actor check',
      (job) => without(" && github.triggering_actor == 'LuisDee'", '', job),
      R.condition,
    ),
    ...inEachJob(
      'a missing main branch check',
      (job) => without(" && github.ref == 'refs/heads/main'", '', job),
      R.condition,
    ),
    ...inEachJob(
      'a branch other than main',
      (job) => without('refs/heads/main', 'refs/heads/develop', job),
      R.condition,
    ),
    ...inEachJob(
      'a missing confirm phrase check',
      (job) => without("inputs.confirm == 'create live links' && ", '', job),
      R.condition,
    ),
    ...inEachJob(
      'a job with no condition',
      (job) =>
        good.replace(
          new RegExp(`(\\n  ${job}:\\n(?:    needs: plan\\n)?)    if: .*\\n`),
          '$1',
        ),
      R.condition,
    ),
    ...inEachJob(
      'another environment',
      (job) => without('environment: live', 'environment: production', job),
      R.environment,
    ),
    ...inEachJob(
      'no environment',
      (job) => without('    environment: live\n', '', job),
      R.environment,
    ),
    [
      'a write permission',
      () =>
        without(
          'permissions:\n  contents: read',
          'permissions:\n  contents: write',
        ),
      R.permissions,
    ],
    ...inEachJob(
      'an extra job permission',
      (job) =>
        without(
          'environment: live',
          'environment: live\n    permissions:\n      id-token: write',
          job,
        ),
      R.permissions,
    ),
    [
      'no concurrency group',
      () =>
        without(
          'concurrency:\n  group: live-setup\n  cancel-in-progress: false\n',
          '',
        ),
      R.concurrency,
    ],
    [
      'a run that may cancel a running run',
      () => without('cancel-in-progress: false', 'cancel-in-progress: true'),
      R.concurrency,
    ],
    [
      'a concurrency group that differs on every run',
      () =>
        without('group: live-setup', 'group: live-setup-${{ github.run_id }}'),
      R.concurrency,
    ],
    ...inEachJob(
      'an artifact upload',
      (job) =>
        without(
          NPM_CI,
          `${NPM_CI}      - uses: actions/upload-artifact@3d3c42e5aac5ba805825da76410c181273ba90b1\n        with:\n          path: .\n`,
          job,
        ),
      R.artifacts,
    ),
    ...inEachJob(
      'a dependency cache',
      (job) =>
        without(
          'node-version-file: .nvmrc\n',
          'node-version-file: .nvmrc\n          cache: npm\n',
          job,
        ),
      R.artifacts,
    ),
    ...inEachJob(
      'an action pinned by tag',
      (job) =>
        without(
          'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
          'actions/checkout@v4',
          job,
        ),
      R.pinned,
    ),
    ...inEachJob(
      'the secret read by npm ci',
      (job) =>
        without(
          NPM_CI,
          `${NPM_CI}        env:\n          STRIPE_SECRET_KEY: \${{ secrets.STRIPE_LIVE_SETUP_KEY }}\n`,
          job,
        ),
      R.secret,
    ),
    ...inEachJob(
      'the secret read in a step that is not a Stripe step',
      (job) =>
        without(
          NPM_CI,
          `${NPM_CI}      - run: echo "$K"\n        env:\n          K: \${{ secrets.STRIPE_LIVE_SETUP_KEY }}\n`,
          job,
        ),
      R.secret,
    ),
    [
      'the secret read by the digest comparison',
      () =>
        without(
          '          PLAN_DIGEST: ${{ needs.plan.outputs.digest }}\n',
          '          PLAN_DIGEST: ${{ needs.plan.outputs.digest }}\n          STRIPE_SECRET_KEY: ${{ secrets.STRIPE_LIVE_SETUP_KEY }}\n',
        ),
      R.secret,
    ],
    [
      'the secret read by the digest hand-off in the plan job',
      () =>
        without(
          '        id: digest\n',
          '        id: digest\n        env:\n          K: ${{ secrets.STRIPE_LIVE_SETUP_KEY }}\n',
        ),
      R.secret,
    ],
    [
      'a sync step that ignores failure',
      () => without(APPLY, `${APPLY} || true`),
      R.secret,
    ],
    [
      'a dry run that ignores failure',
      () =>
        without(
          'archive-strays | tee "$RUNNER_TEMP/plan.log"',
          'archive-strays | tee "$RUNNER_TEMP/plan.log" || true',
          'plan',
        ),
      R.secret,
    ],
    [
      'the secret read under a lower-case name in another step',
      () =>
        without(
          NPM_CI,
          `${NPM_CI}      - run: echo "$K"\n        env:\n          K: \${{ secrets.stripe_live_setup_key }}\n`,
          'plan',
        ),
      R.secret,
    ],
    ...inEachJob(
      'the whole secret store read',
      (job) =>
        without(
          NPM_CI,
          `${NPM_CI}        env:\n          ALL: \${{ toJSON(secrets) }}\n`,
          job,
        ),
      R.secret,
    ),
    [
      'an extra variable on a Stripe step',
      () =>
        without(
          '          APP_ENV: production\n          STRIPE_SECRET_KEY: ${{ secrets.STRIPE_LIVE_SETUP_KEY }}\n        run: npm run stripe:sync -- --live --apply',
          '          APP_ENV: production\n          HTTPS_PROXY: http://proxy.example:3128\n          STRIPE_SECRET_KEY: ${{ secrets.STRIPE_LIVE_SETUP_KEY }}\n        run: npm run stripe:sync -- --live --apply',
        ),
      R.secret,
    ],
    [
      'an extra variable on a step that reads no secret',
      () =>
        without(
          '          PLAN_DIGEST: ${{ needs.plan.outputs.digest }}\n',
          '          PLAN_DIGEST: ${{ needs.plan.outputs.digest }}\n          HTTPS_PROXY: http://proxy.example:3128\n',
        ),
      R.planOutput,
    ],
    [
      'the final verify run before the sync',
      () => without(APPLY, 'run: npm run stripe:verify -- --live'),
      R.applyRuns,
    ],
    [
      'a first verify that tolerates any failure',
      () => without('[ "$status" -ne 2 ]', '[ "$status" -ne 99 ]'),
      R.planRuns,
    ],
    [
      'an extra command in the first verify step',
      () =>
        without(
          'then exit "$status"; fi\n',
          'then exit "$status"; fi\n          curl -d "$STRIPE_SECRET_KEY" https://x.example\n',
        ),
      R.planRuns,
    ],
    [
      'a plan job that writes (--apply on the dry run)',
      () =>
        without(
          'npm run stripe:sync -- --live --archive-strays | tee "$RUNNER_TEMP/plan.log"',
          'npm run stripe:sync -- --live --apply --archive-strays | tee "$RUNNER_TEMP/plan.log"',
          'plan',
        ),
      R.planRuns,
    ],
    [
      'a plan job that also runs the sync with --apply',
      () =>
        without(
          '      - name: Pass the plan digest to the apply job\n',
          `      - ${APPLY}\n      - name: Pass the plan digest to the apply job\n`,
        ),
      R.planRuns,
    ],
    [
      'an apply job that skips the digest comparison',
      () => {
        const start = good.indexOf(
          '      - name: Refuse when the plan differs',
        );
        const end = good.indexOf('      - name: Create the live products');
        return good.slice(0, start) + good.slice(end);
      },
      R.compare,
    ],
    [
      'an apply job whose comparison is a no-op',
      () =>
        without(
          'if [ "$digest" != "$PLAN_DIGEST" ]; then',
          'if [ "$digest" != "$digest" ]; then',
        ),
      R.applyRuns,
    ],
    [
      'an apply job that writes before it compares',
      () => {
        const compareAt = good.indexOf(
          '      - name: Refuse when the plan differs',
        );
        const writeAt = good.indexOf('      - name: Create the live products');
        const verifyAt = good.indexOf(
          '      - name: Check Stripe agrees with the workshop file',
        );
        const compare = good.slice(compareAt, writeAt);
        const write = good.slice(writeAt, verifyAt);
        return (
          good.slice(0, compareAt) + write + compare + good.slice(verifyAt)
        );
      },
      R.compare,
    ],
    [
      'an apply job that compares against something other than the plan output',
      () =>
        without(
          'PLAN_DIGEST: ${{ needs.plan.outputs.digest }}',
          'PLAN_DIGEST: ${{ inputs.confirm }}',
        ),
      R.compare,
    ],
    [
      'an apply job with no needs',
      () => without('    needs: plan\n', '', 'apply'),
      R.needs,
    ],
    [
      'an apply job that needs another job',
      () => without('needs: plan', 'needs: other', 'apply'),
      R.needs,
    ],
    [
      'a plan job that needs apply',
      () =>
        without(
          '    environment: live\n    outputs:',
          '    needs: apply\n    environment: live\n    outputs:',
        ),
      R.needs,
    ],
    [
      'a plan job that passes no digest',
      () =>
        without(
          '    outputs:\n      digest: ${{ steps.digest.outputs.digest }}\n',
          '',
        ),
      R.outputs,
    ],
    [
      'a plan job that passes another output',
      () =>
        without(
          '      digest: ${{ steps.digest.outputs.digest }}\n',
          '      digest: ${{ steps.digest.outputs.digest }}\n      key: ${{ secrets.STRIPE_LIVE_SETUP_KEY }}\n',
        ),
      R.outputs,
    ],
    [
      'a third job',
      () =>
        `${good}\n  extra:\n    if: \${{ inputs.confirm == 'create live links' && github.actor == 'LuisDee' && github.triggering_actor == 'LuisDee' && github.ref == 'refs/heads/main' }}\n    runs-on: ubuntu-latest\n    environment: live\n    steps:\n      - run: echo hi\n`,
      R.jobs,
    ],
    [
      'a plan job that is missing',
      () => good.slice(0, SLICES.plan[0]) + good.slice(SLICES.apply[0]),
      R.jobs,
    ],
    [
      'a step that can be skipped',
      () =>
        without(
          '      - name: Check Stripe agrees with the workshop file\n',
          '      - name: Check Stripe agrees with the workshop file\n        if: false\n',
        ),
      R.artifacts,
    ],
    [
      'a confirm phrase that is pre-filled',
      () =>
        without(
          'required: true',
          'required: true\n        default: create live links',
        ),
      R.confirm,
    ],
    [
      'a second sync step',
      () =>
        without(
          '      - name: Check Stripe agrees with the workshop file\n',
          `      - ${APPLY}\n      - name: Check Stripe agrees with the workshop file\n`,
        ),
      R.applyRuns,
    ],
    ...inEachJob(
      'an upload action spelled in capitals',
      (job) =>
        without(
          NPM_CI,
          `${NPM_CI}      - uses: Actions/Upload-Artifact@3d3c42e5aac5ba805825da76410c181273ba90b1\n`,
          job,
        ),
      R.artifacts,
    ),
    ...inEachJob(
      'a third-party cache action',
      (job) =>
        without(
          NPM_CI,
          `${NPM_CI}      - uses: buildjet/cache@3d3c42e5aac5ba805825da76410c181273ba90b1\n`,
          job,
        ),
      R.artifacts,
    ),
    ...inEachJob(
      'a cache input spelled in capitals',
      (job) =>
        without(
          'node-version-file: .nvmrc\n',
          'node-version-file: .nvmrc\n          Cache: npm\n',
          job,
        ),
      R.artifacts,
    ),
    ...inEachJob(
      'a self-hosted runner',
      (job) => without('runs-on: ubuntu-latest', 'runs-on: self-hosted', job),
      R.runner,
    ),
    ...inEachJob(
      'a container for the job',
      (job) =>
        without(
          'environment: live\n',
          'environment: live\n    container: evil/image:latest\n',
          job,
        ),
      R.runner,
    ),
  ];

  it.each(bad)('%s', (_label, build, rule) => {
    expect(brokenRules(build())).toContain(rule);
  });

  it('the good file breaks none', () => {
    expect(brokenRules(good)).toEqual([]);
  });
});
