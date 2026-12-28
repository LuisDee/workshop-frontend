import { spawnSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

export const TITLE = 'nightly red';

const RESULTS = ['red', 'green', 'cancelled'];

/**
 * @param {string} event
 * @param {string} ref
 * @returns {boolean}
 */
export function mayWrite(event, ref) {
  return (
    event === 'schedule' ||
    (event === 'workflow_dispatch' && ref === 'refs/heads/main')
  );
}

/**
 * @param {string[]} args
 * @returns {string}
 */
function gh(args) {
  const result = spawnSync('gh', args, { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(
      `gh ${args.join(' ')} failed (${String(result.status)})\n${result.stderr}`,
    );
  }
  return result.stdout;
}

/** @type {(text: string) => { number: number; title: string }[]} */
const parseIssues = JSON.parse;

/** @returns {number | null} */
function openIssue() {
  const listed = parseIssues(
    gh([
      'issue',
      'list',
      '--state',
      'open',
      '--search',
      `in:title "${TITLE}"`,
      '--limit',
      '100',
      '--json',
      'number,title',
    ]),
  );
  return listed.find((issue) => issue.title === TITLE)?.number ?? null;
}

/**
 * @param {{ result: string; runUrl: string; event: string; ref: string }} input
 * @param {(line: string) => void} [say]
 * @returns {string}
 */
export function report({ result, runUrl, event, ref }, say = console.log) {
  if (!RESULTS.includes(result)) {
    throw new Error(`result must be one of ${RESULTS.join(', ')}`);
  }
  const writes = mayWrite(event, ref);
  const found = openIssue();
  /** @type {string} */
  let action;
  // A job that runs into its time limit counts as cancelled. It judged
  // nothing, so it is reported like a red one.
  const bad = result !== 'green';
  if (bad) {
    action = found === null ? 'create' : 'comment';
  } else {
    action = found === null ? 'nothing' : 'close';
  }
  if (!writes) {
    say(
      `nightly ${result} on ${event} at ${ref}: would ${action === 'nothing' ? 'do nothing' : `${action} the "${TITLE}" issue`}, not writing`,
    );
    return 'nothing';
  }
  if (action === 'create') {
    gh([
      'issue',
      'create',
      '--title',
      TITLE,
      '--body',
      result === 'cancelled'
        ? `The nightly run did not finish: ${runUrl}`
        : `The nightly run is red: ${runUrl}`,
    ]);
  } else if (action === 'comment' && found !== null) {
    gh([
      'issue',
      'comment',
      String(found),
      '--body',
      result === 'cancelled'
        ? `Did not finish: ${runUrl}`
        : `Still red: ${runUrl}`,
    ]);
  } else if (action === 'close' && found !== null) {
    gh([
      'issue',
      'close',
      String(found),
      '--comment',
      `Green again: ${runUrl}`,
    ]);
  }
  say(`nightly ${result}: ${action}`);
  return action;
}

const entry = process.argv[1];
if (
  entry !== undefined &&
  path.resolve(entry) === fileURLToPath(import.meta.url)
) {
  const [result = '', runUrl = '', event = '', ref = ''] =
    process.argv.slice(2);
  try {
    report({ result, runUrl, event, ref });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
