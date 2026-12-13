import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

export const environment = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith('STRIPE_')),
);

/**
 * @param {string} command
 * @param {string[]} args
 * @param {import('node:child_process').SpawnOptions} options
 * @returns {Promise<{ status: number | null, output: string }>}
 */
export function run(command, args, options) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      ...options,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    /** @param {Buffer} chunk */
    const collect = (chunk) => {
      output += chunk.toString();
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('close', (status) => {
      resolve({ status, output });
    });
  });
}

/** @param {string[]} args */
export function mise(...args) {
  try {
    return execFileSync('mise', args, { encoding: 'utf8' }).trim();
  } catch {
    throw new Error(
      `mise could not resolve "${args.join(' ')}". Install with: mise use -g java@temurin-25 http:tla2tools`,
    );
  }
}

export function tlcTools() {
  return {
    java: path.join(mise('where', 'java'), 'bin', 'java'),
    jar: path.join(mise('where', 'http:tla2tools'), 'tla2tools.jar'),
  };
}

/**
 * @param {{ java: string, jar: string }} tools
 * @param {{ scratch: string, folder: string, spec: string, name: string }} job
 */
export function tlc({ java, jar }, { scratch, folder, spec, name }) {
  const meta = mkdtempSync(path.join(scratch, 'meta-'));
  return run(
    java,
    [
      '-cp',
      jar,
      'tlc2.TLC',
      '-workers',
      'auto',
      '-metadir',
      meta,
      '-config',
      `${name}.cfg`,
      spec,
    ],
    { cwd: folder },
  );
}

/** @param {string} output */
export function violatedInvariants(output) {
  return [...output.matchAll(/Invariant (\w+) is violated/g)]
    .map((m) => m[1])
    .join(',');
}

/** @typedef {{ testResults: { assertionResults: { status: string, title: string }[] }[] }} Report */

/**
 * @param {{ root: string, scratch: string, config: string, env: Record<string, string>, label: string }} job
 */
export async function vitestRun({ root, scratch, config, env, label }) {
  const report = path.join(scratch, `vitest-${label}.json`);
  const result = await run(
    path.join(root, 'node_modules', '.bin', 'vitest'),
    ['run', '-c', config, '--reporter=json', `--outputFile=${report}`],
    { cwd: root, env: { ...environment, ...env } },
  );
  /** @type {string[]} */
  let failed;
  /** @type {string[]} */
  let passed = [];
  try {
    /** @type {unknown} */
    const parsed = JSON.parse(readFileSync(report, 'utf8'));
    const json = /** @type {Report} */ (parsed);
    const results = json.testResults.flatMap((file) => file.assertionResults);
    failed = results.filter((t) => t.status !== 'passed').map((t) => t.title);
    passed = results.filter((t) => t.status === 'passed').map((t) => t.title);
  } catch {
    failed = ['harness did not report'];
  }
  return { ...result, failed, passed };
}
