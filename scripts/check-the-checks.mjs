import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  cleanupSync,
  exec,
  makeCopy,
  makeTemp,
  sweepStale,
} from './lib/scratch-copy.mjs';
import { fanout, limiter } from './lib/fanout.mjs';
import { loadCheckFaults } from './lib/fault-registry.mjs';
import { GATES } from './gates.mjs';
import { commitAll, git } from './lib/gate-seeds.mjs';

/** @typedef {import('./lib/fault-registry.mjs').CheckFault} CheckFault */
/** @typedef {import('./lib/fault-registry.mjs').MutationFault} MutationFault */
/** @typedef {import('./lib/fault-registry.mjs').CommandFault} CommandFault */
/** @typedef {import('./lib/fault-registry.mjs').TypeFault} TypeFault */
/** @typedef {import('./lib/fault-registry.mjs').FormatFault} FormatFault */
/** @typedef {import('./lib/fault-registry.mjs').LintFault} LintFault */
/** @typedef {import('./lib/fault-registry.mjs').RuleFault} RuleFault */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const PREFIX = 'check-the-checks-';

/**
 * @param {string} dir
 * @param {string} file
 * @param {string} content
 * @param {boolean} [append]
 */
async function seed(dir, file, content, append = false) {
  const target = path.join(dir, file);
  await mkdir(path.dirname(target), { recursive: true });
  const before = append ? await readFile(target, 'utf8') : '';
  await writeFile(target, before + content);
}

/** @param {string} dir @param {{ file: string; content?: string; edit?: { from: string; to: string } }} fault */
async function seedLint(dir, fault) {
  if (fault.edit === undefined) {
    return seed(dir, fault.file, fault.content ?? '', 'append' in fault);
  }
  const target = path.join(dir, fault.file);
  const original = await readFile(target, 'utf8');
  if (!original.includes(fault.edit.from)) {
    throw new Error(`edit target not found in ${fault.file}`);
  }
  await writeFile(target, original.replace(fault.edit.from, fault.edit.to));
}

const LINT_COMMAND = 'eslint --max-warnings 0 .';

/** @type {(text: string) => { scripts: Record<string, string | undefined> }} */
const parsePackage = JSON.parse;

/** @typedef {{ filePath: string; messages: { ruleId: string | null; message: string }[] }[]} EslintReport */

/** @type {(text: string) => EslintReport} */
const parseReport = JSON.parse;

/** @param {{ ruleId: string | null; message: string }} message */
function ruleOf({ ruleId, message }) {
  if (ruleId !== null) return ruleId;
  return message.startsWith('Unused eslint-disable directive')
    ? 'unused-eslint-disable-directive'
    : 'parse-error';
}

/**
 * @param {string} dir
 * @param {{ name: string; file: string; rules: string[]; says?: string }[]} faults
 */
async function lintRows(dir, faults) {
  const pkg = parsePackage(
    await readFile(path.join(dir, 'package.json'), 'utf8'),
  );
  const runsEslint = (pkg.scripts.lint ?? '').includes(LINT_COMMAND);
  const result = await exec(
    'npx',
    [
      'eslint',
      '--max-warnings',
      '0',
      '--format',
      'json',
      ...faults.map(({ file }) => file),
    ],
    dir,
  );
  /** @type {Map<string, Set<string>>} */
  const fired = new Map();
  /** @type {Map<string, string>} */
  const said = new Map();
  try {
    for (const { filePath, messages } of parseReport(result.stdout)) {
      const file = path.relative(dir, filePath);
      fired.set(file, new Set(messages.map(ruleOf)));
      said.set(file, messages.map(({ message }) => message).join('\n'));
    }
  } catch {
    return faults.map(({ name }) => ({
      name,
      ok: false,
      text: `eslint gave no report: ${result.output.slice(0, 300)}`,
    }));
  }
  return faults.map((fault) => {
    const names = [...(fired.get(fault.file) ?? [])].sort();
    const expected = [...fault.rules].sort();
    const ok =
      runsEslint &&
      names.join(',') === expected.join(',') &&
      (said.get(fault.file) ?? '').includes(fault.says ?? '');
    return {
      name: fault.name,
      ok,
      text: `eslint fired ${names.join(', ') || 'nothing'}${ok ? '' : `, expected ${expected.join(', ')}${fault.says === undefined ? '' : ` saying ${fault.says}`}`}${runsEslint ? '' : `, but npm run lint no longer runs ${LINT_COMMAND}`}`,
    };
  });
}

/** @param {import('./lib/fault-registry.mjs').ScriptFault} fault */
async function scriptRow(fault) {
  const args = [fault.script, ...fault.args];
  if (fault.message !== undefined) {
    const parent = await makeTemp(PREFIX);
    const file = path.join(parent, 'message.txt');
    await writeFile(file, fault.message);
    args.push(file);
  }
  const result = await exec('node', args, root, fault.env);
  const ok =
    result.status === fault.exit && result.output.includes(fault.says ?? '');
  return {
    name: fault.name,
    ok,
    text: `${fault.script}  exit ${String(result.status)}, expected ${String(fault.exit)}${fault.says === undefined || ok ? '' : `, output lacks ${fault.says}`}`,
  };
}

const REQUIRED_GATE_SCRIPTS = [
  { command: 'matrix', script: 'check:credit' },
  { command: 'matrix', script: 'check:features' },
  { command: 'matrix', script: 'check:checks:core' },
  { command: 'matrix', script: 'check:checks:commands' },
  { command: 'nightly-matrix', script: 'check:checks:mutants:1' },
  { command: 'nightly-matrix', script: 'check:checks:mutants:2' },
];

/** @type {(text: string) => { include: { script: string }[] }} */
const parseMatrix = JSON.parse;

/** @param {string} command */
async function matrixScripts(command) {
  const result = await exec('node', ['scripts/gates.mjs', command], root);
  try {
    return parseMatrix(result.stdout).include.map(({ script }) => script);
  } catch {
    return [];
  }
}

async function gateRows() {
  const listed = {
    matrix: await matrixScripts('matrix'),
    'nightly-matrix': await matrixScripts('nightly-matrix'),
  };
  return REQUIRED_GATE_SCRIPTS.map(({ command, script }) => {
    const ok =
      listed[/** @type {keyof typeof listed} */ (command)].includes(script);
    return {
      name: `gates: ${script} stays in the ${command === 'matrix' ? 'gate list' : 'nightly gate list'}`,
      ok,
      text: `scripts/gates.mjs ${command}  ${ok ? `lists ${script}` : `does not list ${script}`}`,
    };
  });
}

/**
 * lefthook passes the message file as {1}.
 *
 * @param {{ name: string; message: string; exit: number }} fault
 */
async function hookRow(fault) {
  const parent = await makeTemp(PREFIX);
  const file = path.join(parent, 'message.txt');
  await writeFile(file, fault.message);
  const result = await exec(
    'npx',
    ['lefthook', 'run', 'commit-msg', file],
    root,
  );
  const ok = (result.status === 0) === (fault.exit === 0);
  return {
    name: fault.name,
    ok,
    text: `lefthook run commit-msg  exit ${String(result.status)}, expected ${fault.exit === 0 ? '0' : 'non-zero'}`,
  };
}

/**
 * @param {{
 *   lint: LintFault[];
 *   type: TypeFault[];
 *   format: FormatFault[];
 *   rule: RuleFault[];
 * }} faults
 */
async function sharedRows({ lint, type, format, rule }) {
  const { dir } = await makeCopy(root, PREFIX);
  const lintFaults = [...lint, ...rule];
  for (const fault of lintFaults) await seedLint(dir, fault);
  for (const fault of format) await seed(dir, fault.file, fault.content);
  for (const fault of type) await seed(dir, fault.file, fault.content);

  const [lintResult, formatResult, typeResult] = await Promise.all([
    lintRows(dir, lintFaults),
    format.length === 0
      ? undefined
      : exec(
          'npx',
          ['prettier', '--check', ...format.map(({ file }) => file)],
          dir,
        ),
    type.length === 0 ? undefined : exec('npm', ['run', 'typecheck'], dir),
  ]);

  const typeRows = type.map((fault) => {
    const ok =
      typeResult !== undefined &&
      typeResult.status !== 0 &&
      typeResult.output.includes(fault.file) &&
      typeResult.output.toLowerCase().includes(fault.code);
    return {
      name: fault.name,
      ok,
      text: `npm run typecheck  exit ${String(typeResult?.status)}  ${ok ? `names ${fault.file} ${fault.code}` : `does not name ${fault.file} ${fault.code}${typeResult === undefined ? '' : `  last output: ${typeResult.output.slice(-400)}`}`}`,
    };
  });
  const formatRows = format.map((fault) => {
    const ok =
      formatResult !== undefined &&
      formatResult.status !== 0 &&
      formatResult.output.includes(fault.file);
    return {
      name: fault.name,
      ok,
      text: `prettier --check  exit ${String(formatResult?.status)}  ${ok ? `names ${fault.file}` : `does not name ${fault.file}`}`,
    };
  });
  return [
    ...lintResult.slice(0, lint.length),
    ...typeRows,
    ...formatRows,
    ...lintResult.slice(lint.length),
  ];
}

/**
 * @param {MutationFault} fault
 */
async function mutationRow(fault) {
  const { dir } = await makeCopy(root, PREFIX);
  for (const change of fault.changes) {
    if (change.edit === undefined) {
      await seed(dir, change.file, change.content);
      continue;
    }
    const target = path.join(dir, change.file);
    const original = await readFile(target, 'utf8');
    if (!original.includes(change.edit.from)) {
      return { name: fault.name, ok: false, text: 'edit target not found' };
    }
    await writeFile(target, original.replace(change.edit.from, change.edit.to));
  }
  // The file whose tests were gutted, and one that must still pass beside it.
  const seeded = await exec(
    'npm',
    [
      'run',
      'test:mutation',
      '--',
      '--mutate',
      `${fault.expect},${fault.healthy}`,
    ],
    dir,
  );
  const passing = seeded.output.includes(
    `PASS  ${fault.healthy}  mutation score`,
  );
  const failing = [
    ...seeded.output.matchAll(/^FAIL {2}(\S+) {2}mutation score/gm),
  ]
    .map((match) => match[1] ?? '')
    .sort();
  const ok =
    seeded.status !== 0 && failing.join(',') === fault.expect && passing;
  return {
    name: fault.name,
    ok,
    text: `npm run test:mutation  exit ${String(seeded.status)}  FAIL ${failing.join(', ') || 'no file'}${ok ? '' : `, expected ${fault.expect} to fail and ${fault.healthy} to pass`}`,
  };
}

/** @param {import('./lib/fault-registry.mjs').PlaywrightFault} fault */
async function playwrightRow(fault) {
  const { dir } = await makeCopy(root, PREFIX);
  for (const change of fault.changes) {
    if (change.edit === undefined) {
      await seed(dir, change.file, change.content);
      continue;
    }
    const target = path.join(dir, change.file);
    const original = await readFile(target, 'utf8');
    if (!original.includes(change.edit.from)) {
      return { name: fault.name, ok: false, text: 'edit target not found' };
    }
    await writeFile(target, original.replace(change.edit.from, change.edit.to));
  }
  const result = await exec(
    'npx',
    [
      'playwright',
      'test',
      fault.spec,
      `--project=${fault.project}`,
      '--grep',
      fault.grep,
      '--reporter=list',
    ],
    dir,
  );
  const failing = result.output
    .split('\n')
    .filter((line) => /^\s*\d+\) /.test(line));
  const missed = fault.fails.filter(
    (name) => !failing.some((line) => line.includes(name)),
  );
  const ok = result.status !== 0 && missed.length === 0;
  return {
    name: fault.name,
    ok,
    text: `playwright ${fault.spec}  exit ${String(result.status)}  ${ok ? `fails ${fault.fails.map((name) => `"${name}"`).join(', ')}` : `still passing: ${missed.join('; ')}${result.output.slice(-300)}`}`,
  };
}

/** @param {CommandFault} fault */
async function commandRow(fault) {
  const { dir } = await makeCopy(root, PREFIX);
  const args = ['run', ...fault.command.split(' ')];
  const baseline = await exec('npm', args, dir);
  if (baseline.status !== 0) {
    return {
      name: fault.name,
      ok: false,
      text: `npm run ${fault.command}  exit ${String(baseline.status)}  baseline already fails`,
    };
  }
  const target = path.join(dir, fault.file);
  const original = await readFile(target, 'utf8');
  if (!original.includes(fault.edit.from)) {
    return { name: fault.name, ok: false, text: 'edit target not found' };
  }
  await writeFile(target, original.replace(fault.edit.from, fault.edit.to));
  const seeded = await exec('npm', args, dir);
  return {
    name: fault.name,
    ok: seeded.status !== 0,
    text: `npm run ${fault.command}  exit ${String(seeded.status)}`,
  };
}

/** @param {CommandFault[]} faults */
async function commandRows(faults) {
  /** @type {Awaited<ReturnType<typeof commandRow>>[]} */
  const rows = [];
  for (const fault of faults) rows.push(await commandRow(fault));
  return rows;
}

/** @param {import('./lib/fault-registry.mjs').SyncFault} fault */
async function syncRow(fault) {
  const { dir } = await makeCopy(root, PREFIX);
  await seed(dir, fault.file, fault.content);
  const result = await exec('npx', ['astro', 'sync'], dir);
  const ok =
    result.status !== 0 &&
    result.output.includes(path.basename(fault.file)) &&
    result.output.includes(fault.says);
  return {
    name: fault.name,
    ok,
    text: `astro sync  exit ${String(result.status)}  ${ok ? `names ${fault.file} and its alt field` : `does not name ${fault.file} and its alt field: ${result.output.slice(-600)}`}`,
  };
}

const OFFLINE_NAME = 'e2e: outside request in offline mode';
const OUTSIDE_URL = 'https://outside.invalid/seeded.png';

async function offlineRow() {
  const { dir } = await makeCopy(root, PREFIX);
  const config = path.join(dir, 'astro.config.mjs');
  const csp = '"img-src \'self\' data:"';
  const original = await readFile(config, 'utf8');
  if (!original.includes(csp)) {
    return { name: OFFLINE_NAME, ok: false, text: 'csp line not found' };
  }
  await writeFile(
    config,
    original.replace(csp, `"img-src 'self' data: https://outside.invalid"`),
  );
  const page = path.join(dir, 'src/layouts/Layout.astro');
  const markup = await readFile(page, 'utf8');
  await writeFile(
    page,
    markup.replace(
      '<main id="main" tabindex="-1">',
      `<main id="main" tabindex="-1"><img src="${OUTSIDE_URL}" alt="" />`,
    ),
  );
  const result = await exec(
    'npx',
    [
      'playwright',
      'test',
      'tests/e2e/offline.spec.ts',
      '--project=offline-desktop',
    ],
    dir,
  );
  const ok = result.status !== 0 && result.output.includes(OUTSIDE_URL);
  return {
    name: OFFLINE_NAME,
    ok,
    text: `playwright offline spec  exit ${String(result.status)}  ${ok ? `names ${OUTSIDE_URL}` : `does not name ${OUTSIDE_URL}: ${result.output.slice(-600)}`}`,
  };
}

/**
 * @param {import('./lib/fault-registry.mjs').AffectedFault} fault
 */
async function affectedRow(fault) {
  const gate = GATES.find((candidate) => candidate.name === fault.gate);
  if (gate === undefined) {
    return { name: fault.name, ok: false, text: `no gate named ${fault.gate}` };
  }
  const { dir } = await makeCopy(root, PREFIX);
  git(dir, ['init', '-q', '-b', 'main']);
  await appendFile(path.join(dir, '.git', 'info', 'exclude'), 'node_modules\n');
  commitAll(dir);
  git(dir, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  git(dir, ['checkout', '-q', '-b', 'seeded']);
  await seedLint(dir, fault);
  const work = await exec(
    'node',
    ['scripts/gates.mjs', 'has-work', gate.name],
    dir,
    { GATES_BASE: 'origin/main' },
  );
  const runs = work.stdout.trim() === 'true';
  const seeded = await exec('npm', ['run', gate.script], dir);
  const ok = runs && seeded.status !== 0;
  return {
    name: fault.name,
    ok,
    text: `has-work ${gate.name} ${runs ? 'true' : `says ${work.stdout.trim() || 'nothing'}`}  npm run ${gate.script}  exit ${String(seeded.status)}`,
  };
}

const faults = await loadCheckFaults();

/**
 * @template {CheckFault['kind']} K
 * @param {K} kind
 * @returns {Extract<CheckFault, { kind: K }>[]}
 */
const ofKind = (kind) =>
  /** @type {Extract<CheckFault, { kind: K }>[]} */ (
    faults.filter((fault) => fault.kind === kind)
  );

const GROUPS = ['core', 'commands', 'mutants'];
const args = process.argv.slice(2);
const groupArg = args.find((arg) => arg.startsWith('--group='));
const group = groupArg?.slice('--group='.length) ?? '';
if (group !== '' && !GROUPS.includes(group)) {
  throw new Error(`--group must be one of ${GROUPS.join(', ')}`);
}
const shardArg = args.find((arg) => arg.startsWith('--shard='));
const [shardIndex = 1, shardCount = 1] = (
  shardArg?.slice('--shard='.length) ?? '1/1'
)
  .split('/')
  .map(Number);
if (
  !Number.isInteger(shardIndex) ||
  !Number.isInteger(shardCount) ||
  shardIndex < 1 ||
  shardIndex > shardCount
) {
  throw new Error('--shard must be k/n with 1 <= k <= n');
}
/** @param {number} position */
const inShard = (position) => position % shardCount === shardIndex - 1;
const only = args.find((arg) => !arg.startsWith('--')) ?? '';
/** @param {string} name */
const inGroup = (name) => group === '' || group === name;
/** @param {{ name: string }} fault */
const wanted = ({ name }) => name.includes(only);
const shared = {
  lint: ofKind('lint'),
  type: ofKind('type'),
  format: ofKind('format'),
  rule: ofKind('rule'),
};
const sharedNames = [
  ...shared.lint,
  ...shared.type,
  ...shared.format,
  ...shared.rule,
];
const mutationFaults = ofKind('mutation');

const limit = limiter(fanout(Infinity));
let failed = false;
try {
  await sweepStale(PREFIX);
  const [
    sharedResult,
    scripts,
    commands,
    offline,
    imageAlt,
    playwrightRows,
    mutation,
  ] = await Promise.all([
    inGroup('core') && sharedNames.some(wanted)
      ? limit(() => sharedRows(shared))
      : [],
    inGroup('core')
      ? Promise.all([
          ...ofKind('script')
            .filter(wanted)
            .map((fault) => limit(() => scriptRow(fault))),
          ...ofKind('affected')
            .filter(wanted)
            .map((fault) => limit(() => affectedRow(fault))),
          limit(gateRows),
          ...ofKind('hook')
            .filter(wanted)
            .map((fault) => limit(() => hookRow(fault))),
        ]).then((rows) => rows.flat())
      : [],
    limit(() =>
      commandRows(inGroup('commands') ? ofKind('command').filter(wanted) : []),
    ),
    inGroup('commands') && wanted({ name: OFFLINE_NAME })
      ? limit(offlineRow)
      : [],
    Promise.all(
      inGroup('commands')
        ? ofKind('sync')
            .filter(wanted)
            .map((fault) => limit(() => syncRow(fault)))
        : [],
    ),
    Promise.all(
      inGroup('commands')
        ? ofKind('playwright')
            .filter(wanted)
            .map((fault) => limit(() => playwrightRow(fault)))
        : [],
    ),
    Promise.all(
      mutationFaults
        .filter((fault, position) => inShard(position) && wanted(fault))
        .filter(() => inGroup('mutants'))
        .map((fault) => limit(() => mutationRow(fault))),
    ),
  ]);
  const beforeRules =
    shared.lint.length + shared.type.length + shared.format.length;
  const order = [
    ...sharedResult.slice(0, beforeRules),
    ...mutation,
    ...commands,
    ...sharedResult.slice(beforeRules),
    ...scripts,
    ...[offline].flat(),
    ...imageAlt,
    ...playwrightRows,
  ];
  for (const { name, ok, text } of order.filter(wanted)) {
    failed ||= !ok;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${text}`);
  }
} finally {
  cleanupSync();
}

process.exit(failed ? 1 : 0);
