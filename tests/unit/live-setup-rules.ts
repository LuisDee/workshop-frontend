import { parse } from 'yaml';

export const SECRET_NAME = 'STRIPE_LIVE_SETUP_KEY';
const SECRET_REFERENCE = `secrets.${SECRET_NAME}`;

interface Step {
  id?: string;
  name?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
  [key: string]: unknown;
}
interface Job {
  if?: string;
  needs?: unknown;
  outputs?: Record<string, string>;
  environment?: string | { name?: string };
  permissions?: unknown;
  steps?: Step[];
  [key: string]: unknown;
}
interface Workflow {
  on?: Record<string, unknown>;
  permissions?: unknown;
  concurrency?: { group?: string; 'cancel-in-progress'?: unknown };
  jobs?: Record<string, Job>;
  [key: string]: unknown;
}

export interface Rule {
  readonly name: string;
  readonly holds: (workflow: Workflow, text: string) => boolean;
}

const FIRST_VERIFY = [
  'status=0',
  'npm run stripe:verify -- --live || status=$?',
  'if [ "$status" -ne 0 ] && [ "$status" -ne 2 ]; then exit "$status"; fi',
].join('\n');

const DRY_RUN = [
  'set -o pipefail',
  'npm run stripe:sync -- --live --archive-strays | tee "$RUNNER_TEMP/plan.log"',
].join('\n');

const READ_DIGEST = [
  `digest=$(sed -n 's/^plan digest: \\([0-9a-f]\\{64\\}\\)$/\\1/p' "$RUNNER_TEMP/plan.log")`,
  '[[ "$digest" =~ ^[0-9a-f]{64}$ ]] || { echo "no plan digest in the dry run"; exit 1; }',
];

const PASS_DIGEST = [
  ...READ_DIGEST,
  'echo "plan digest: $digest"',
  'echo "digest=$digest" >> "$GITHUB_OUTPUT"',
].join('\n');

const COMPARE_DIGEST = [
  ...READ_DIGEST,
  'if [ "$digest" != "$PLAN_DIGEST" ]; then',
  '  echo "refused: the plan changed since the plan job (plan $PLAN_DIGEST, now $digest). Nothing was written. Start the job again and read the new plan."',
  '  exit 1',
  'fi',
  'echo "plan matches: $digest"',
].join('\n');

const APPLY = 'npm run stripe:sync -- --live --apply --archive-strays';
const FINAL_VERIFY = 'npm run stripe:verify -- --live';

/** Exact run text of every step, in order, per job. */
const EXPECTED_RUNS: Readonly<Record<string, readonly string[]>> = {
  plan: ['npm ci', FIRST_VERIFY, DRY_RUN, PASS_DIGEST],
  apply: ['npm ci', DRY_RUN, COMPARE_DIGEST, APPLY, FINAL_VERIFY],
};
const JOB_NAMES = Object.keys(EXPECTED_RUNS);
const SECRET_STEPS_PER_JOB: Readonly<Record<string, number>> = {
  plan: 2,
  apply: 3,
};
const SECRET_STEP_COUNT = Object.values(SECRET_STEPS_PER_JOB).reduce(
  (a, b) => a + b,
  0,
);

const ALLOWED_ACTIONS: Readonly<Record<string, readonly string[]>> = {
  'actions/checkout': ['persist-credentials'],
  'actions/setup-node': ['node-version-file'],
};

const ALLOWED_STEP_KEYS = ['id', 'name', 'uses', 'with', 'run', 'env'];
const ALLOWED_JOB_KEYS = [
  'if',
  'needs',
  'outputs',
  'runs-on',
  'timeout-minutes',
  'environment',
  'steps',
];
const ALLOWED_TOP_KEYS = ['name', 'on', 'permissions', 'concurrency', 'jobs'];
const DIGEST_OUTPUT = '${{ steps.digest.outputs.digest }}';
const DIGEST_INPUT = '${{ needs.plan.outputs.digest }}';
const STRIPE_ENV = JSON.stringify({
  APP_ENV: 'production',
  STRIPE_SECRET_KEY: `\${{ ${SECRET_REFERENCE} }}`,
});

const only = (keys: string[], allowed: readonly string[]) =>
  keys.every((key) => allowed.includes(key));
const normal = (text: string) => text.replace(/\s+/g, ' ');
const jobsOf = (w: Workflow) => Object.values(w.jobs ?? {});
const stepsOf = (w: Workflow) => jobsOf(w).flatMap((j) => j.steps ?? []);
const actionOf = (uses: string) => uses.replace(/@.*$/, '');
const runsOf = (job: Job | undefined) =>
  (job?.steps ?? []).flatMap((s) => (s.run ? [s.run.trim()] : []));
const readsSecret = (s: Step) => JSON.stringify(s).includes(SECRET_NAME);

export const RULES: readonly Rule[] = [
  {
    name: 'its only trigger is workflow_dispatch',
    holds: (w) =>
      Object.keys(w.on ?? {}).join() === 'workflow_dispatch' &&
      only(Object.keys(w), ALLOWED_TOP_KEYS),
  },
  {
    name: 'it has one required text input, confirm',
    holds: (w) => {
      const dispatch = (w.on?.workflow_dispatch ?? {}) as {
        inputs?: Record<string, Record<string, unknown>>;
      };
      const given = dispatch.inputs ?? {};
      const confirm = given.confirm ?? {};
      return (
        Object.keys(given).join() === 'confirm' &&
        confirm.required === true &&
        confirm.type === 'string' &&
        !('default' in confirm)
      );
    },
  },
  {
    name: 'there are exactly two jobs, plan and apply',
    holds: (w) =>
      JSON.stringify(Object.keys(w.jobs ?? {}).sort()) ===
      JSON.stringify([...JOB_NAMES].sort()),
  },
  {
    name: 'every job runs only for the confirm phrase, the owner and main',
    holds: (w) =>
      jobsOf(w).length > 0 &&
      jobsOf(w).every((j) => {
        const condition = normal(j.if ?? '')
          .replace(/^\$\{\{\s*|\s*\}\}$/g, '')
          .trim();
        return (
          condition.split(' && ').sort().join(' && ') ===
          [
            "github.actor == 'LuisDee'",
            "github.ref == 'refs/heads/main'",
            "github.triggering_actor == 'LuisDee'",
            "inputs.confirm == 'create live links'",
          ].join(' && ')
        );
      }),
  },
  {
    name: 'every job uses the environment live',
    holds: (w) =>
      jobsOf(w).length > 0 &&
      jobsOf(w).every((j) =>
        typeof j.environment === 'string'
          ? j.environment === 'live'
          : j.environment?.name === 'live',
      ),
  },
  {
    name: 'every job runs on a GitHub-hosted runner and sets nothing else',
    holds: (w) =>
      jobsOf(w).length > 0 &&
      jobsOf(w).every(
        (j) =>
          j['runs-on'] === 'ubuntu-latest' &&
          only(Object.keys(j), ALLOWED_JOB_KEYS),
      ),
  },
  {
    name: 'apply needs plan, and plan needs nothing',
    holds: (w) => {
      const needs = w.jobs?.apply?.needs;
      return (
        (needs === 'plan' ||
          (Array.isArray(needs) &&
            needs.length === 1 &&
            needs[0] === 'plan')) &&
        w.jobs?.plan?.needs === undefined
      );
    },
  },
  {
    name: 'plan hands its digest to apply and sets no other output',
    holds: (w) =>
      JSON.stringify(w.jobs?.plan?.outputs) ===
        JSON.stringify({ digest: DIGEST_OUTPUT }) &&
      w.jobs?.apply?.outputs === undefined &&
      (w.jobs?.plan?.steps ?? []).some(
        (s) => s.id === 'digest' && !readsSecret(s),
      ),
  },
  {
    name: 'permissions are contents: read and nothing else',
    holds: (w) =>
      JSON.stringify(w.permissions) === JSON.stringify({ contents: 'read' }) &&
      jobsOf(w).every((j) => j.permissions === undefined),
  },
  {
    name: 'concurrency is set and never cancels a running job',
    holds: (w) =>
      typeof w.concurrency?.group === 'string' &&
      w.concurrency.group !== '' &&
      !w.concurrency.group.includes('${{') &&
      w.concurrency['cancel-in-progress'] === false,
  },
  {
    name: 'no artifact upload and no cache',
    holds: (w) =>
      stepsOf(w).every((s) => {
        if (!only(Object.keys(s), ALLOWED_STEP_KEYS)) return false;
        if (s.uses === undefined) return true;
        const allowedInputs = ALLOWED_ACTIONS[actionOf(s.uses)];
        return (
          allowedInputs !== undefined &&
          only(Object.keys(s.with ?? {}), allowedInputs)
        );
      }),
  },
  {
    name: 'every action is pinned by commit sha',
    holds: (w) =>
      stepsOf(w).every(
        (s) => s.uses === undefined || /@[0-9a-f]{40}$/.test(s.uses),
      ),
  },
  {
    name: 'only the five Stripe steps read the secret, each as production, and none can fail quietly',
    holds: (w, text) => {
      const steps = stepsOf(w);
      const reading = steps.filter(readsSecret);
      const references = text.match(/secrets\b[^\s}]*/gi) ?? [];
      return (
        reading.length === SECRET_STEP_COUNT &&
        references.length === SECRET_STEP_COUNT &&
        references.every((reference) => reference === SECRET_REFERENCE) &&
        reading.every(
          (s) =>
            JSON.stringify(s.env) === STRIPE_ENV &&
            /npm run stripe:(verify|sync)/.test(s.run ?? ''),
        ) &&
        JOB_NAMES.every(
          (name) =>
            (w.jobs?.[name]?.steps ?? []).filter(readsSecret).length ===
            SECRET_STEPS_PER_JOB[name],
        ) &&
        steps.every((s) => !/\|\|\s*(true|:|exit 0)/.test(s.run ?? ''))
      );
    },
  },
  {
    name: 'no step but the digest comparison reads the plan output, and it sets nothing else',
    holds: (w) =>
      stepsOf(w)
        .filter((s) => !readsSecret(s))
        .every(
          (s) =>
            s.env === undefined ||
            JSON.stringify(s.env) ===
              JSON.stringify({ PLAN_DIGEST: DIGEST_INPUT }),
        ),
  },
  {
    name: 'plan runs verify (drift allowed), a dry run and the digest hand-off, in that order',
    holds: (w) =>
      JSON.stringify(runsOf(w.jobs?.plan)) ===
      JSON.stringify(EXPECTED_RUNS.plan),
  },
  {
    name: 'apply plans again, compares the digest, then syncs with --apply and verifies (must pass), in that order',
    holds: (w) =>
      JSON.stringify(runsOf(w.jobs?.apply)) ===
      JSON.stringify(EXPECTED_RUNS.apply),
  },
  {
    name: 'apply compares the digest before its first write and gets it from the plan job',
    holds: (w) => {
      const steps = w.jobs?.apply?.steps ?? [];
      const compare = steps.findIndex((s) =>
        (s.run ?? '').includes('"$PLAN_DIGEST"'),
      );
      const write = steps.findIndex((s) => (s.run ?? '').includes('--apply'));
      return (
        compare !== -1 &&
        write > compare &&
        JSON.stringify(steps[compare]?.env) ===
          JSON.stringify({ PLAN_DIGEST: DIGEST_INPUT })
      );
    },
  },
];

export function brokenRules(text: string): string[] {
  const workflow = parse(text) as Workflow;
  return RULES.filter((rule) => !rule.holds(workflow, text)).map(
    (rule) => rule.name,
  );
}
