import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { plan, verifyGates } from './gates.mjs';
import {
  buildReceipt,
  fetchBase,
  gitOut,
  mergedTree,
  workingTree,
  writeReceipt,
} from './lib/receipt.mjs';
import { formatRow, runGates, writeEvidence } from './run-gates.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const startedAt = new Date().toISOString();
const base = fetchBase(root);
const commit = gitOut(root, ['rev-parse', 'HEAD']);
const merged = mergedTree(commit, base, root);
const treeAtStart = workingTree(root);

/**
 * @param {import('./lib/receipt.mjs').ReceiptGate[]} gates
 * @param {boolean} interrupted
 * @param {string} tree
 */
function receiptFor(gates, interrupted, tree) {
  return buildReceipt({
    commit,
    base,
    tree,
    commitTree: gitOut(root, ['rev-parse', 'HEAD^{tree}']),
    mergedTree: merged.ok ? merged.tree : null,
    conflictFiles: merged.ok ? [] : merged.files,
    gates,
    interrupted,
    startedAt,
    endedAt: new Date().toISOString(),
  });
}

writeReceipt(root, receiptFor([], true, treeAtStart));

const gateList = verifyGates();
const result = runGates(gateList, {
  cwd: root,
  selection: plan(gateList),
});
console.log('\nverify');
for (const row of result.rows) console.log(formatRow(row));
writeEvidence(result, path.join(root, 'evidence', 'verify.json'));

const gates = result.rows.map((row) => ({
  name: row.name,
  exit: row.exit,
  seconds: row.seconds,
  ...(row.status === 'SKIP' ? { skipped: row.reason } : {}),
}));
const treeAtEnd = workingTree(root);
const receipt = receiptFor(
  treeAtEnd === treeAtStart
    ? gates
    : [...gates, { name: 'tree-unchanged', exit: 1, seconds: 0 }],
  false,
  treeAtStart,
);
writeReceipt(root, receipt);
console.log(`receipt ${receipt.result}: ${receipt.tree}`);
process.exit(receipt.result === 'PASSED' ? 0 : 1);
