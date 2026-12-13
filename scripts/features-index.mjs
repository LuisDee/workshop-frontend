import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FEATURES_DIR = path.join(
  root,
  '.claude',
  'skills',
  'verify-workshop',
  'features',
);

/** @typedef {{ file: string; title: string; summary: string }} FeatureEntry */

/**
 * @param {string} file
 * @param {string} text
 * @returns {{ entry?: FeatureEntry; problems: string[] }}
 */
function parseFeature(file, text) {
  const lines = text.split('\n');
  const add = `Add this at the very top of ${file}:\n---\nsummary: <one line saying what the feature covers>\n---`;
  if (lines[0] !== '---') {
    return { problems: [`${file}: no front matter. ${add}`] };
  }
  const close = lines.indexOf('---', 1);
  if (close === -1) {
    return { problems: [`${file}: the front matter is never closed. ${add}`] };
  }
  const front = lines.slice(1, close);
  const at = front.findIndex((line) => line.startsWith('summary:'));
  if (at === -1) return { problems: [`${file}: no summary line. ${add}`] };
  const summary = (front[at] ?? '').slice('summary:'.length).trim();
  const next = front[at + 1];
  const continued = next !== undefined && /^\s+\S/.test(next);
  if (summary === '' || summary === '>' || summary === '|' || continued) {
    return {
      problems: [
        `${file}: the summary is empty or spans more than one line. Put it on one line as \`summary: <text>\`.`,
      ],
    };
  }
  const heading = lines.slice(close + 1).find((line) => line.startsWith('# '));
  if (heading === undefined) {
    return {
      problems: [`${file}: no \`# Title\` heading after the front matter.`],
    };
  }
  return {
    entry: { file, title: heading.slice(2).trim(), summary },
    problems: [],
  };
}

/**
 * Every .md file in the folder except README.md, sorted by file name.
 * @param {string} dir
 * @returns {{ entries: FeatureEntry[]; problems: string[] }}
 */
export function readFeatures(dir) {
  const names = readdirSync(dir)
    .filter((name) => name.endsWith('.md') && name !== 'README.md')
    .sort();
  /** @type {FeatureEntry[]} */
  const entries = [];
  /** @type {string[]} */
  const problems = [];
  for (const name of names) {
    const parsed = parseFeature(
      name,
      readFileSync(path.join(dir, name), 'utf8'),
    );
    if (parsed.entry !== undefined) entries.push(parsed.entry);
    problems.push(...parsed.problems);
  }
  return { entries, problems };
}

/**
 * @param {readonly FeatureEntry[]} entries
 * @returns {string}
 */
export function renderIndex(entries) {
  return entries
    .map(({ file, title, summary }) => `- [${title}](./${file}) ${summary}`)
    .join('\n');
}

const entry = process.argv[1];
if (
  entry !== undefined &&
  path.resolve(entry) === fileURLToPath(import.meta.url)
) {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const dirAt = args.indexOf('--dir');
  const dirArg = dirAt === -1 ? undefined : args[dirAt + 1];
  const { entries, problems } = readFeatures(
    dirArg === undefined ? FEATURES_DIR : path.resolve(dirArg),
  );
  if (check) {
    for (const problem of problems) console.error(`features:index ${problem}`);
    console.log(
      `features:index:check ${String(entries.length)} features, ${String(problems.length)} problems`,
    );
    process.exit(problems.length === 0 ? 0 : 1);
  }
  for (const problem of problems) console.error(`features:index ${problem}`);
  console.log(renderIndex(entries));
  process.exit(problems.length === 0 ? 0 : 1);
}
