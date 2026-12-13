import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { IMAGE_BUDGETS } from './images/budgets.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const BUILD_ASSETS = path.join(
  root,
  '.cloudflare/output/v1/workers/default/assets',
);

/** @type {Record<string, keyof typeof IMAGE_BUDGETS>} */
const FORMATS = {
  '.avif': 'avif',
  '.webp': 'webp',
  '.jpg': 'jpg',
  '.jpeg': 'jpg',
  '.png': 'png',
  '.gif': 'gif',
};

/**
 * @param {string} dir
 * @returns {string[] | undefined}
 */
function imageFiles(dir) {
  const astro = path.join(dir, '_astro');
  /** @type {string[]} */
  let names;
  try {
    names = readdirSync(astro);
  } catch {
    return undefined;
  }
  return names
    .filter((name) => path.extname(name).toLowerCase() in FORMATS)
    .sort()
    .map((name) => path.join(astro, name));
}

/**
 * @param {string} dir
 * @param {typeof IMAGE_BUDGETS} budgets
 * @returns {{ images: number; problems: string[] }}
 */
export function checkImages(dir, budgets) {
  const files = imageFiles(dir);
  /** @type {string[]} */
  const problems = [];
  if (files === undefined) {
    return {
      images: 0,
      problems: [
        `${path.join(dir, '_astro')} does not exist, nothing was checked`,
      ],
    };
  }
  for (const file of files) {
    const format = FORMATS[path.extname(file).toLowerCase()];
    const budget =
      format === undefined ? undefined : budgets[format].budgetBytes;
    const bytes = statSync(file).size;
    if (budget !== undefined && bytes > budget) {
      problems.push(
        `${file} is ${String(bytes)} B, over its budget of ${String(budget)} B`,
      );
    }
  }
  return { images: files.length, problems };
}

/**
 * @param {readonly string[]} argv
 * @returns {{ check: boolean; dir: string | undefined }}
 */
function parseArgs(argv) {
  let check = false;
  /** @type {string | undefined} */
  let dir;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const value = argv[index + 1];
    if (arg === '--check') check = true;
    else if (arg === '--dir' && value !== undefined) {
      dir = path.resolve(value);
      index += 1;
    } else {
      console.error(`images: unknown argument ${String(arg)}`);
      process.exit(2);
    }
  }
  return { check, dir };
}

const entry = process.argv[1];
if (
  entry !== undefined &&
  path.resolve(entry) === fileURLToPath(import.meta.url)
) {
  const { check, dir } = parseArgs(process.argv.slice(2));
  if (!check) {
    console.error('images: pass --check');
    process.exit(2);
  }
  let target = dir;
  if (target === undefined) {
    const build = spawnSync('npx', ['astro', 'build'], {
      cwd: root,
      stdio: 'inherit',
    });
    if (build.status !== 0) {
      console.error('images: the build failed');
      process.exit(1);
    }
    target = BUILD_ASSETS;
  }
  const { images, problems } = checkImages(target, IMAGE_BUDGETS);
  for (const problem of problems) console.error(problem);
  console.log(
    `images:check ${String(images)} images, ${String(problems.length)} problems`,
  );
  process.exit(problems.length === 0 ? 0 : 1);
}
