import process from 'node:process';
import { GATES } from './gates.mjs';
import {
  checkPullRequest,
  checkReceipt,
  fetchBase,
  RERUN,
} from './lib/receipt.mjs';

const USAGE = `usage:
  npm run receipt -- check --head <sha>   exit 1 with the reason when no passing receipt matches
  npm run receipt -- pr <number>          fresh clone, merge, receipt lookup; exit 3 on a merge conflict`;

const gateNames = GATES.map((gate) => gate.name);
const cwd = process.cwd();
const [command, ...rest] = process.argv.slice(2);

/** @param {{ name: string; exit: number; seconds: number }[]} gates */
function printGates(gates) {
  for (const gate of gates) {
    console.log(
      `  ${gate.name}  exit ${String(gate.exit)}  ${gate.seconds.toFixed(1)}s`,
    );
  }
}

if (command === 'check') {
  const at = rest.indexOf('--head');
  const head = at === -1 ? undefined : rest[at + 1];
  if (head === undefined) {
    console.error(USAGE);
    process.exit(2);
  }
  const base = fetchBase(cwd);
  const verdict = checkReceipt({ head, base, cwd, gateNames });
  if (!verdict.ok) {
    console.log(
      `REFUSED: ${verdict.reason}.${verdict.command === undefined ? '' : ` Run \`${verdict.command}\` and post again.`}`,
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
  const result = checkPullRequest({ number, cwd, gateNames });
  const where = `pull request ${String(number)} head ${result.head.slice(0, 9)}, origin/main ${result.base.slice(0, 9)}`;
  if (result.status === 'conflict') {
    console.log(`CONFLICT: ${where} do not merge. Conflicting files:`);
    for (const file of result.files) console.log(`  ${file}`);
    process.exit(3);
  }
  if (!result.verdict.ok) {
    console.log(`REFUSED: ${where}`);
    console.log(`  ${result.verdict.reason}. Rerun with \`${RERUN}\`.`);
    process.exit(1);
  }
  console.log(`PASS: ${where}`);
  printGates(result.verdict.gates ?? []);
} else {
  console.error(USAGE);
  process.exit(2);
}
