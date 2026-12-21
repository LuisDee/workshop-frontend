import { parse } from 'yaml';

export const SECRET_NAME = 'STRIPE_LIVE_SETUP_KEY';

interface Step {
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
  'continue-on-error'?: unknown;
}
interface Job {
  if?: string;
  environment?: string | { name?: string };
  permissions?: unknown;
  env?: Record<string, string>;
  steps?: Step[];
}
interface Workflow {
  on?: Record<string, unknown>;
  permissions?: unknown;
  concurrency?: { group?: string; 'cancel-in-progress'?: unknown };
  jobs?: Record<string, Job>;
}

export interface Rule {
  readonly name: string;
  readonly holds: (workflow: Workflow, text: string) => boolean;
}

const normal = (text: string) => text.replace(/\s+/g, ' ');
const jobsOf = (w: Workflow) => Object.values(w.jobs ?? {});
const stepsOf = (w: Workflow) => jobsOf(w).flatMap((j) => j.steps ?? []);

export const RULES: readonly Rule[] = [
  {
    name: 'its only trigger is workflow_dispatch',
    holds: (w) => Object.keys(w.on ?? {}).join() === 'workflow_dispatch',
  },
  {
    name: 'it has one required text input, confirm',
    holds: (w) => {
      const inputs = (w.on?.workflow_dispatch ?? {}) as {
        inputs?: Record<string, { required?: boolean; type?: string }>;
      };
      const given = inputs.inputs ?? {};
      return (
        Object.keys(given).join() === 'confirm' &&
        given.confirm?.required === true &&
        given.confirm.type === 'string'
      );
    },
  },
  {
    name: 'the job runs only for the confirm phrase and the owner',
    holds: (w) =>
      jobsOf(w).length === 1 &&
      jobsOf(w).every((j) => {
        const condition = normal(j.if ?? '')
          .replace(/^\$\{\{\s*|\s*\}\}$/g, '')
          .trim();
        const parts = condition.split(' && ').sort();
        return (
          parts.join(' && ') ===
          [
            "github.actor == 'LuisDee'",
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
      w.concurrency['cancel-in-progress'] === false,
  },
  {
    name: 'no artifact upload and no cache',
    holds: (w) =>
      stepsOf(w).every(
        (s) =>
          !/upload-artifact|actions\/cache|upload-pages|gh-pages/.test(
            s.uses ?? '',
          ) && !('cache' in (s.with ?? {})),
      ),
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
      return (
        steps.length > 0 &&
        reading.length === 3 &&
        text.split(SECRET_NAME).length - 1 === 3 &&
        reading.every(
          (s) =>
            s.env?.STRIPE_SECRET_KEY === `\${{ secrets.${SECRET_NAME} }}` &&
            s.env.APP_ENV === 'production' &&
            /npm run stripe:(verify|sync)/.test(s.run ?? ''),
        ) &&
        steps.every(
          (s) =>
            !('continue-on-error' in s) && !/\|\|\s*true/.test(s.run ?? ''),
        )
      );
    },
  },
  {
    name: 'the steps run in order: verify (drift allowed), sync --apply, verify (must pass)',
    holds: (w) => {
      const runs = stepsOf(w).flatMap((s) => (s.run ? [s.run.trim()] : []));
      const at = (pattern: RegExp) => runs.findIndex((r) => pattern.test(r));
      const first = at(
        /^status=0\nnpm run stripe:verify -- --live \|\| status=\$\?/,
      );
      const sync = runs.indexOf('npm run stripe:sync -- --live --apply');
      const last = runs.indexOf('npm run stripe:verify -- --live');
      return (
        runs[0] === 'npm ci' &&
        first > 0 &&
        sync > first &&
        last > sync &&
        (runs[first] ?? '').includes(
          '[ "$status" -ne 0 ] && [ "$status" -ne 2 ]; then exit "$status"',
        )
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
