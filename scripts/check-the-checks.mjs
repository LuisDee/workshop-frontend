import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skipped = new Set(['node_modules', 'dist', '.git', '.astro']);

/** @type {{ name: string; file: string; content: string; command: string }[]} */
const FAULTS = [
  {
    name: 'unused variable',
    file: 'scripts/seeded-unused-variable.mjs',
    content: 'const unused = 1;\n',
    command: 'lint',
  },
  {
    name: 'floating promise',
    file: 'src/seeded-floating-promise.ts',
    content: 'Promise.resolve(1);\n',
    command: 'lint',
  },
  {
    name: 'stale eslint-disable directive',
    file: 'src/seeded-stale-directive.ts',
    content:
      '// eslint-disable-next-line no-console\nexport const value = 1;\n',
    command: 'lint',
  },
  {
    name: 'type error in astro file',
    file: 'src/pages/seeded-type-error.astro',
    content:
      "---\nconst count: number = 'not a number';\n---\n\n<p>{count}</p>\n",
    command: 'typecheck',
  },
  {
    name: 'badly formatted astro file',
    file: 'src/pages/seeded-bad-format.astro',
    content: '---\n---\n<div    class="a"   >   <p>x</p></div>\n',
    command: 'format:check',
  },
];

/**
 * @param {string} dir
 * @param {string} command
 */
function run(dir, command) {
  const result = spawnSync('npm', ['run', command], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, CI: '1' },
  });
  return {
    status: result.status ?? 1,
    output: `${result.stdout}${result.stderr}`,
  };
}

/** @param {(typeof FAULTS)[number]} fault */
async function check(fault) {
  const dir = await mkdtemp(path.join(tmpdir(), 'check-the-checks-'));
  try {
    await cp(root, dir, {
      recursive: true,
      filter: (source) => !skipped.has(path.basename(source)),
    });
    await symlink(
      path.join(root, 'node_modules'),
      path.join(dir, 'node_modules'),
    );

    const baseline = run(dir, fault.command);
    if (baseline.status !== 0) {
      return {
        status: baseline.status,
        ok: false,
        note: 'baseline already fails',
      };
    }

    const target = path.join(dir, fault.file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, fault.content);
    const seeded = run(dir, fault.command);
    return { status: seeded.status, ok: seeded.status !== 0, note: '' };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

let failed = false;
for (const fault of FAULTS) {
  const { status, ok, note } = await check(fault);
  failed ||= !ok;
  const suffix = note === '' ? '' : ` (${note})`;
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${fault.name}  npm run ${fault.command}  exit ${String(status)}${suffix}`,
  );
}

process.exit(failed ? 1 : 0);
