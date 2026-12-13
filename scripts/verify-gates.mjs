import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { GATES, plan } from './gates.mjs';
import { formatRow, runGates, writeEvidence } from './run-gates.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const result = runGates(GATES, { cwd: root, selection: plan(GATES) });
console.log('\nverify');
for (const row of result.rows) console.log(formatRow(row));
writeEvidence(result, path.join(root, 'evidence', 'verify.json'));
process.exit(result.ok ? 0 : 1);
