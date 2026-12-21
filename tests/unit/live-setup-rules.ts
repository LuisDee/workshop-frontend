import { parse } from 'yaml';

export const SECRET_NAME = 'STRIPE_LIVE_SETUP_KEY';
const SECRET_REFERENCE = `secrets.${SECRET_NAME}`;

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
  [key: string]: unknown;
}
interface Job {
  if?: string;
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

const EXPECTED_RUNS = [
  'npm ci',
  FIRST_VERIFY,
  'npm run stripe:sync -- --live --apply --archive-strays',
  'npm run stripe:verify -- --live',
];

const ALLOWED_ACTIONS: Readonly<Record<string, readonly string[]>> = {
  'actions/checkout': ['persist-credentials'],
  'actions/setup-node': ['node-version-file'],
};

const ALLOWED_STEP_KEYS = ['name', 'uses', 'with', 'run', 'env'];
const ALLOWED_JOB_KEYS = [
  'if',
  'runs-on',
  'timeout-minutes',
  'environment',
  'steps',
];
const ALLOWED_TOP_KEYS = ['name', 'on', 'permissions', 'concurrency', 'jobs'];

const only = (keys: string[], allowed: readonly string[]) =>
  keys.every((key) => allowed.includes(key));
const normal = (text: string) => text.replace(/\s+/g, ' ');
const jobsOf = (w: Workflow) => Object.values(w.jobs ?? {});
const stepsOf = (w: Workflow) => jobsOf(w).flatMap((j) => j.steps ?? []);
const actionOf = (uses: string) => uses.replace(/@.*$/, '');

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
    name: 'the job runs only for the confirm phrase, the owner and main',
    holds: (w) =>
      jobsOf(w).length === 1 &&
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
    name: 'the job uses the environment live',
    holds: (w) =>
      jobsOf(w).every((j) =>
        typeof j.environment === 'string'
          ? j.environment === 'live'
          : j.environment?.name === 'live',
      ),
  },
  {
    name: 'the job runs on a GitHub-hosted runner and sets nothing else',
    holds: (w) =>
      jobsOf(w).every(
        (j) =>
          j['runs-on'] === 'ubuntu-latest' &&
          only(Object.keys(j), ALLOWED_JOB_KEYS),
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
    name: 'only the three Stripe steps read the secret, each as production, and none can fail quietly',
    holds: (w, text) => {
      const steps = stepsOf(w);
      const reading = steps.filter((s) =>
        JSON.stringify(s).includes(SECRET_NAME),
      );
      const references = text.match(/secrets\b[^\s}]*/gi) ?? [];
      return (
        reading.length === 3 &&
        references.length === 3 &&
        references.every((reference) => reference === SECRET_REFERENCE) &&
        reading.every(
          (s) =>
            JSON.stringify(s.env) ===
              JSON.stringify({
                APP_ENV: 'production',
                STRIPE_SECRET_KEY: `\${{ ${SECRET_REFERENCE} }}`,
              }) && /npm run stripe:(verify|sync)/.test(s.run ?? ''),
        ) &&
        steps.every((s) => !/\|\|\s*(true|:|exit 0)/.test(s.run ?? ''))
      );
    },
  },
  {
    name: 'the steps run in order: verify (drift allowed), sync --apply, verify (must pass)',
    holds: (w) => {
      const runs = stepsOf(w).flatMap((s) => (s.run ? [s.run.trim()] : []));
      return JSON.stringify(runs) === JSON.stringify(EXPECTED_RUNS);
    },
  },
];

export function brokenRules(text: string): string[] {
  const workflow = parse(text) as Workflow;
  return RULES.filter((rule) => !rule.holds(workflow, text)).map(
    (rule) => rule.name,
  );
}
