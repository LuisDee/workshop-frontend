import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const TOOLS =
  'claude|anthropic|gpt|chatgpt|openai|copilot|gemini|codex|cursor|opus|sonnet|haiku';
const CREDITS = [
  new RegExp(`\\b[\\w-]*-by:.*\\b(${TOOLS})\\b`, 'i'),
  new RegExp(
    `\\b(generated|written|made|created|assisted|authored|built|produced)\\s+(with|by|using)\\s+\\[?(${TOOLS})\\b`,
    'i',
  ),
  /^\s*\u{1F916}/u,
];

/**
 * @param {string} text
 * @returns {string | undefined}
 */
export function findCredit(text) {
  return text
    .split(/\r?\n/)
    .find((line) => CREDITS.some((pattern) => pattern.test(line)));
}

/**
 * @param {string} source
 * @param {string} text
 * @returns {string | undefined}
 */
function refusal(source, text) {
  const line = findCredit(text);
  return line === undefined
    ? undefined
    : `${source} credits a model or a tool: "${line.trim()}"\nDelete that line.`;
}

/**
 * @param {string} range
 * @returns {string}
 */
function commitMessages(range) {
  return execFileSync('git', ['log', '--format=%B', range], {
    encoding: 'utf8',
  });
}

/** @returns {string[]} */
function refusals() {
  const {
    CI,
    PR_BASE_SHA = '',
    PR_HEAD_SHA = '',
    PR_TITLE = '',
    PR_BODY = '',
  } = process.env;
  const inCi = CI !== undefined && CI !== '';
  /** @type {[string, string][]} */
  const sources = [
    ['The pull request title', PR_TITLE],
    ['The pull request body', PR_BODY],
  ];
  if (!inCi) {
    sources.push(['A commit message', commitMessages('origin/main..HEAD')]);
  } else if (PR_BASE_SHA !== '' && PR_HEAD_SHA !== '') {
    sources.push([
      'A commit message',
      commitMessages(`${PR_BASE_SHA}..${PR_HEAD_SHA}`),
    ]);
  }
  return sources.flatMap(([source, text]) => refusal(source, text) ?? []);
}

const entry = process.argv[1];
if (
  entry !== undefined &&
  path.resolve(entry) === fileURLToPath(import.meta.url)
) {
  const fileFlag = process.argv.indexOf('--file');
  const messages =
    fileFlag === -1
      ? refusals()
      : [
          refusal(
            'The commit message',
            readFileSync(process.argv[fileFlag + 1] ?? '', 'utf8'),
          ),
        ].filter((message) => message !== undefined);
  for (const message of messages) console.error(message);
  process.exit(messages.length === 0 ? 0 : 1);
}
