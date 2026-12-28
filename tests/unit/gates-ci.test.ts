import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { GATES, GATES_DIR, PR_GATES, hasWork } from '../../scripts/gates.mjs';
import { loadRegistry } from '../../scripts/lib/registry.mjs';

const MATRIX_RUN = 'npm run ${{ matrix.script }}';

interface Workflow {
  jobs: Record<string, { steps?: { run?: string }[] }>;
}

function scriptsRunBy(workflow: string, matrixScripts: readonly string[]) {
  const scripts = new Set<string>();
  const { jobs } = parse(workflow) as Workflow;
  for (const job of Object.values(jobs)) {
    for (const step of job.steps ?? []) {
      for (const line of (step.run ?? '').split('\n')) {
        const command = line.trim();
        if (command === MATRIX_RUN) {
          matrixScripts.forEach((script) => scripts.add(script));
        }
        const match = /^npm (?:run (\S+)|(test))\b/.exec(command);
        if (match) scripts.add(match[1] ?? match[2] ?? '');
      }
    }
  }
  scripts.delete('');
  return scripts;
}

function drift(workflow: string, gateScripts: readonly string[]) {
  const run = scriptsRunBy(workflow, gateScripts);
  return {
    runButNotGates: [...run].filter((script) => !gateScripts.includes(script)),
    gatesNotRun: gateScripts.filter((script) => !run.has(script)),
  };
}

const MATRIX_COMMANDS = {
  matrix: 'node scripts/gates.mjs matrix',
  nightly: 'node scripts/gates.mjs nightly-matrix',
};

function buildsMatrixFromManifest(workflow: string) {
  const { jobs } = parse(workflow) as {
    jobs: Record<
      string,
      {
        outputs?: { matrix?: string };
        steps?: { id?: string; run?: string }[];
      }
    >;
  };
  const gates = jobs.gates;
  const runOf = (id: string) =>
    gates?.steps?.find((candidate) => candidate.id === id)?.run ?? '';
  return (
    gates?.outputs?.matrix ===
      '${{ steps.nightly.outputs.matrix || steps.matrix.outputs.matrix }}' &&
    runOf('matrix').includes(`$(${MATRIX_COMMANDS.matrix})`) &&
    runOf('nightly').includes(`$(${MATRIX_COMMANDS.nightly})`)
  );
}

const gateScripts = GATES.map((gate) => gate.script);
const ci = readFileSync('.github/workflows/ci.yml', 'utf8');

test('CI runs exactly the gates in the manifest', () => {
  expect(drift(ci, gateScripts)).toEqual({
    runButNotGates: [],
    gatesNotRun: [],
  });
});

test('CI takes its matrix from the manifest', () => {
  const { jobs } = parse(ci) as {
    jobs: Record<string, { strategy?: { matrix?: string } }>;
  };
  expect(jobs.gate?.strategy?.matrix).toBe(
    '${{ fromJSON(needs.gates.outputs.matrix) }}',
  );
});

test('CI builds the matrix by running the manifest', () => {
  expect(buildsMatrixFromManifest(ci)).toBe(true);
  const printed = execFileSync(
    process.execPath,
    ['scripts/gates.mjs', 'matrix'],
    { encoding: 'utf8', env: gatesEnv() },
  );
  const { include } = JSON.parse(printed) as {
    include: ({ shard?: string } & Record<string, unknown>)[];
  };
  const firstOfEach = include
    .filter((gate) => gate.shard === undefined || gate.shard.startsWith('1/'))
    .map((gate) =>
      Object.fromEntries(
        Object.entries(gate).filter(([key]) => key !== 'shard'),
      ),
    );
  expect(firstOfEach).toEqual(PR_GATES);
});

test('the gates job builds the site before it sizes the nightly flake gate', () => {
  const { jobs } = parse(ci) as {
    jobs: Record<
      string,
      { steps?: { id?: string; run?: string; if?: string }[] }
    >;
  };
  const steps = jobs.gates?.steps ?? [];
  const build = steps.findIndex((step) => step.run === 'npm run build');
  const size = steps.findIndex((step) => step.id === 'nightly');
  expect(build).toBeGreaterThan(-1);
  expect(build).toBeLessThan(size);
  expect(steps[build]?.if).toBe("env.GATES_NIGHTLY == '1'");
});

test('every gate script exists in package.json', () => {
  const { scripts } = JSON.parse(readFileSync('package.json', 'utf8')) as {
    scripts: Record<string, string>;
  };
  expect(gateScripts.filter((script) => !(script in scripts))).toEqual([]);
});

const fixture = `
jobs:
  gate:
    steps:
      - run: npm run \${{ matrix.script }}
  extra:
    steps:
      - run: npm run deploy
`;

test('fails when CI runs a command the manifest lacks', () => {
  expect(drift(fixture, gateScripts).runButNotGates).toEqual(['deploy']);
});

test('fails when a manifest gate is not run by CI', () => {
  const withoutMatrix = `
jobs:
  only:
    steps:
      - run: npm run lint
`;
  expect(drift(withoutMatrix, ['lint', 'build']).gatesNotRun).toEqual([
    'build',
  ]);
});

test('fails when the matrix is typed into the workflow', () => {
  const staticMatrix = `
jobs:
  gates:
    outputs:
      matrix: \${{ steps.nightly.outputs.matrix || steps.matrix.outputs.matrix }}
    steps:
      - id: matrix
        run: echo 'matrix={"include":[{"name":"lint","script":"lint"}]}' >> "$GITHUB_OUTPUT"
`;
  expect(buildsMatrixFromManifest(staticMatrix)).toBe(false);
});

beforeEach(() => {
  vi.stubEnv('GATES_FULL', '0');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const GATE_WITH_CHANGES = { name: 'g', script: 'g', reads: ['src/lib/**'] };

test('a gate with no reads list always has work', () => {
  expect(hasWork({ name: 'g', script: 'g' }, () => [])).toBe(true);
});

test('a gate with a reads list has work when the diff touches it', () => {
  expect(hasWork(GATE_WITH_CHANGES, () => ['src/lib/a.ts'])).toBe(true);
});

test('a gate with a reads list skips when the diff does not touch it', () => {
  expect(hasWork(GATE_WITH_CHANGES, () => [])).toBe(false);
});

test('a gate that cannot see its diff runs rather than skips', () => {
  expect(hasWork(GATE_WITH_CHANGES, () => null)).toBe(true);
});

test('the manifest lists every plan gate', () => {
  expect(GATES.map((gate) => gate.name)).toEqual(
    expect.arrayContaining([
      'mutation-changed',
      'flake',
      'audit',
      'lighthouse',
      'sabotage',
    ]),
  );
});

const root = path.resolve('.');
const nodeBin = path.dirname(process.execPath);

function git(cwd: string, ...args: string[]) {
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    cwd,
    stdio: 'pipe',
  });
}

function gatesEnv(env: Record<string, string> = {}) {
  return { PATH: `${nodeBin}:/usr/bin:/bin`, HOME: homedir(), ...env };
}

function hasWorkIn(cwd: string, name: string) {
  return execFileSync(
    process.execPath,
    [path.join(root, 'scripts', 'gates.mjs'), 'has-work', name],
    { cwd, encoding: 'utf8', env: gatesEnv({ GATES_BASE: 'origin/main' }) },
  ).trim();
}

function repoWithBase() {
  const dir = mkdtempSync(path.join(tmpdir(), 'has-work-'));
  git(dir, 'init', '-q', '-b', 'main');
  writeFileSync(path.join(dir, 'README.md'), 'base\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'base');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(dir, 'checkout', '-q', '-b', 'topic');
  return dir;
}

function commitFile(dir: string, file: string) {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), 'x\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', `add ${file}`);
}

test('has-work says false for a content-only change and true for src/lib', () => {
  const dir = repoWithBase();
  commitFile(dir, 'src/content/workshops/a.md');
  expect(hasWorkIn(dir, 'mutation-changed')).toBe('false');
  expect(hasWorkIn(dir, 'flake')).toBe('false');
  expect(hasWorkIn(dir, 'lint')).toBe('true');
  expect(hasWorkIn(dir, 'lighthouse')).toBe('true');
  commitFile(dir, 'src/lib/clamp.ts');
  expect(hasWorkIn(dir, 'mutation-changed')).toBe('true');
  expect(hasWorkIn(dir, 'flake')).toBe('false');
  commitFile(dir, 'tests/e2e/a.spec.ts');
  expect(hasWorkIn(dir, 'flake')).toBe('true');
}, 30_000);

test('has-work runs the gate when there is no origin/main to compare with', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'has-work-'));
  expect(hasWorkIn(dir, 'flake')).toBe('true');
});

test('has-work rejects a name that is not in the manifest', () => {
  expect(() =>
    execFileSync(process.execPath, ['scripts/gates.mjs', 'has-work', 'nope'], {
      stdio: 'pipe',
      env: gatesEnv(),
    }),
  ).toThrow();
});

interface Step {
  id?: string;
  if?: string;
  run?: string;
  uses?: string;
}
interface GateJob {
  if?: string;
  steps: Step[];
}
const gateJob = (parse(ci) as { jobs: { gate: GateJob } }).jobs.gate;
const afterCheckout = gateJob.steps.slice(1);

test('CI filters no pull request by path and no job by condition', () => {
  const { on } = parse(ci) as Record<string, Record<string, unknown>>;
  expect(on).not.toHaveProperty('pull_request.paths');
  expect(on).not.toHaveProperty('push.paths');
  expect(gateJob.if).toBeUndefined();
});

test('every gate step that costs time waits on has_work, so a skipped gate passes fast', () => {
  const costly = afterCheckout.filter(
    (step) =>
      step.uses?.includes('setup-node') === true ||
      step.run === 'npm ci' ||
      /npm run|playwright install|gitleaks|GITLEAKS_RANGE|mailpit/.test(
        step.run ?? '',
      ),
  );
  expect(costly.length).toBeGreaterThanOrEqual(5);
  const ungated = costly.filter(
    (step) => !step.if?.includes("steps.work.outputs.has_work == 'true'"),
  );
  expect(ungated).toEqual([]);
});

test('a skipped gate says why', () => {
  const why = afterCheckout.find(
    (step) => step.if === "steps.work.outputs.has_work != 'true'",
  );
  expect(why?.run).toContain('skipped');
});

test('the Mailpit step pins a release, checks its hash before it unpacks, and runs only for a gate that asks for it', () => {
  const step = afterCheckout.find((s) => s.run?.includes('mailpit') === true);
  expect(step?.if).toContain("steps.work.outputs.has_work == 'true'");
  expect(step?.if).toContain("contains(matrix.setup, 'mailpit')");
  const run = step?.run ?? '';
  expect(run).toMatch(/releases\/download\/v\$\{MAILPIT_VERSION\}\//);
  expect(run.indexOf('sha256sum --check --strict')).toBeGreaterThan(-1);
  expect(run.indexOf('sha256sum --check --strict')).toBeLessThan(
    run.indexOf('tar -xzf'),
  );
  const { env } = step as unknown as { env: Record<string, string> };
  expect(env.MAILPIT_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  expect(env.MAILPIT_SHA256).toMatch(/^[0-9a-f]{64}$/);
});

test('the email catcher gate asks for Mailpit and reads the code it proves', () => {
  const gate = GATES.find((g) => g.name === 'email-catcher');
  expect(gate?.setup).toBe('mailpit');
  expect(gate?.script).toBe('test:email');
  expect(gate?.nightly).not.toBe(true);
  expect(gate?.reads).toEqual(
    expect.arrayContaining([
      'src/email/**',
      'src/record/**',
      'src/scheduled.ts',
      'migrations/**',
      'tests/email/**',
      'src/content/**',
    ]),
  );
});

test('diff-based gates compare a pull request with its base and a push with the commit before it', () => {
  const { jobs } = parse(ci) as {
    jobs: Record<string, { env?: Record<string, string> }>;
  };
  const base = jobs.gate?.env?.GATES_BASE ?? '';
  expect(base).toContain('github.base_ref');
  expect(base).toContain('github.event.before');
});

test('a pull request runs the gate with the environment a push to main sets', () => {
  const { jobs } = parse(ci) as {
    jobs: Record<
      string,
      { steps?: { name?: string; env?: Record<string, string> }[] }
    >;
  };
  const step = jobs.gate?.steps?.find((s) => s.name === 'Run the gate');
  expect(step?.env?.GATES_FULL).toBe('1');
});

test('no CI job or step may continue on error, or a red gate reads green', () => {
  const { jobs } = parse(ci) as {
    jobs: Record<
      string,
      { 'continue-on-error'?: unknown; steps?: Record<string, unknown>[] }
    >;
  };
  const offenders = Object.entries(jobs).flatMap(([name, job]) => [
    ...(job['continue-on-error'] === undefined ? [] : [name]),
    ...(job.steps ?? [])
      .filter((step) => step['continue-on-error'] !== undefined)
      .map(() => `${name} step`),
  ]);
  expect(offenders).toEqual([]);
});

test('the pre-commit hook scans staged changes for secrets', () => {
  const { 'pre-commit': hook } = parse(
    readFileSync('lefthook.yml', 'utf8'),
  ) as { 'pre-commit': { jobs: { run?: string }[] } };
  const scans = hook.jobs.filter((job) =>
    /^gitleaks git --pre-commit --staged\b/.test(job.run ?? ''),
  );
  expect(scans).toHaveLength(1);
});

test('the real gate folder loads and every gate name is unique', async () => {
  const loaded = await loadRegistry(GATES_DIR, { label: 'gate' });
  expect(loaded).toEqual(GATES);
  const names = GATES.map((gate) => gate.name);
  expect(new Set(names).size).toBe(names.length);
});

test('the gates run lint, format, typecheck first', () => {
  expect(GATES.slice(0, 3).map((gate) => gate.name)).toEqual([
    'lint',
    'format',
    'typecheck',
  ]);
});

test('the manifest keeps every gate the pull request flow relies on', () => {
  expect(GATES.map((gate) => gate.name)).toEqual(
    expect.arrayContaining([
      'check-the-checks',
      'lint',
      'build',
      'test',
      'secret-scan',
    ]),
  );
});

function matrixWith(gatesDir: string) {
  return spawnSync(process.execPath, ['scripts/gates.mjs', 'matrix'], {
    encoding: 'utf8',
    env: gatesEnv({ GATES_DIR: gatesDir }),
  });
}

function gatesCopy() {
  const copy = mkdtempSync(path.join(tmpdir(), 'gates-copy-'));
  cpSync(GATES_DIR, copy, { recursive: true });
  const pathspecs = pathToFileURL(
    path.join(root, 'scripts', 'lib', 'pathspecs.mjs'),
  ).href;
  for (const file of readdirSync(copy)) {
    const where = path.join(copy, file);
    writeFileSync(
      where,
      readFileSync(where, 'utf8').replace('../lib/pathspecs.mjs', pathspecs),
    );
  }
  return copy;
}

test('the matrix fails when a gate file in the folder is broken', () => {
  const copy = gatesCopy();
  expect(matrixWith(copy).status).toBe(0);
  writeFileSync(path.join(copy, '15-broken.mjs'), 'export default {{{');
  const broken = matrixWith(copy);
  expect(broken.status).not.toBe(0);
  expect(broken.stderr).toContain('15-broken.mjs');
});

test('the matrix fails when a gate file has an unknown key', () => {
  const copy = gatesCopy();
  writeFileSync(
    path.join(copy, '15-odd.mjs'),
    "export default { name: 'odd', script: 'odd', extra: 1 };\n",
  );
  const odd = matrixWith(copy);
  expect(odd.status).not.toBe(0);
  expect(odd.stderr).toContain('15-odd.mjs');
});

test('the gate job stops at 45 minutes on a pull request, 180 on the nightly, and names its shard', () => {
  const { jobs } = parse(ci) as {
    jobs: Record<string, { name?: string; 'timeout-minutes'?: number }>;
  };
  expect(jobs.gate?.['timeout-minutes']).toBe(
    "${{ github.event_name == 'schedule' && 180 || github.event_name == 'workflow_dispatch' && 180 || 45 }}",
  );
  expect(jobs.gate?.name).toContain('matrix.shard');
});

test('the gate step hands the matrix shard to the gate', () => {
  const { jobs } = parse(ci) as {
    jobs: Record<
      string,
      { steps?: { name?: string; env?: Record<string, string> }[] }
    >;
  };
  const step = jobs.gate?.steps?.find((s) => s.name === 'Run the gate');
  expect(step?.env?.GATE_SHARD).toBe('${{ matrix.shard }}');
});

test('the browser install drops the microsoft apt sources first', () => {
  const { jobs } = parse(ci) as {
    jobs: Record<string, { steps?: { name?: string; run?: string }[] }>;
  };
  const names = (jobs.gate?.steps ?? []).map((step) => step.name ?? '');
  const drop = names.indexOf('Drop the Microsoft apt sources');
  expect(drop).toBeGreaterThan(-1);
  for (const install of [
    'Install Playwright browsers',
    'Install Chromium',
    'Install ffmpeg',
  ]) {
    expect(names.indexOf(install)).toBeGreaterThan(drop);
  }
  expect(jobs.gate?.steps?.[drop]?.run).toContain('microsoft-prod.list');
});
