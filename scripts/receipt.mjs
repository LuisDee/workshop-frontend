import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { GATES, PR_GATES } from './gates.mjs';
import {
  checkPullRequest,
  checkReceipt,
  crossReviewLines,
  fetchBase,
  formatPullRequest,
} from './lib/receipt.mjs';

const USAGE = `usage:
  npm run receipt -- check --head <sha>   exit 1 with the reason when no passing receipt matches
  npm run receipt -- pr <number>          fresh clone, merge the head onto main, npm ci, npm run verify,
                                          then print its receipt and the body's cross-review line.
                                          exit 3 naming the files on a merge conflict, 1 when verify fails`;

const gateNames = PR_GATES.map((gate) => gate.name);
const fullGateNames = GATES.map((gate) => gate.name);
const cwd = process.cwd();
const [command, ...rest] = process.argv.slice(2);

if (command === 'check') {
  const at = rest.indexOf('--head');
  const head = at === -1 ? undefined : rest[at + 1];
  if (head === undefined) {
    console.error(USAGE);
    process.exit(2);
  }
  const base = fetchBase(cwd);
  const verdict = checkReceipt({
    head,
    base,
    cwd,
    gateNames,
    fullGateNames,
  });
  if (!verdict.ok) {
    console.log(
      `REFUSED: ${verdict.reason}.${verdict.command === undefined ? '' : ` Run \`${verdict.command}\`.`}`,
    );
    process.exit(1);
  }
  console.log(`PASS: ${verdict.reason}`);
} else if (command === 'pr') {
  const number = Number(rest[0]);
  if (!Number.isInteger(number) || number <= 0) {
    console.error(USAGE);
    process.exit(2);
  }
  fetchBase(cwd);
  const result = checkPullRequest({ number, cwd, gateNames, fullGateNames });
  const body = spawnSync(
    'gh',
    ['pr', 'view', String(number), '--json', 'body', '-q', '.body'],
    { cwd, encoding: 'utf8' },
  );
  const crossReview = body.status === 0 ? crossReviewLines(body.stdout) : null;
  const { lines, exit } = formatPullRequest(number, result, crossReview);
  for (const line of lines) console.log(line);
  process.exit(exit);
} else {
  console.error(USAGE);
  process.exit(2);
}
