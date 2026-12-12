import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { checkFfmpeg, ffmpegVersionLine } from './video/ffmpeg.mjs';
import { readManifest } from './video/manifest.mjs';
import { checkManifest, renderManifest } from './video/render.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** @param {string} message */
function fail(message) {
  console.error(message);
  process.exit(1);
}

/**
 * @param {readonly string[]} argv
 * @returns {{ check: boolean; manifest: string; out: string }}
 */
function parseArgs(argv) {
  let check = false;
  let manifest = path.join(root, 'media', 'manifest.json');
  let out = path.join(root, 'public', 'media');
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const value = argv[index + 1];
    if (arg === '--check') check = true;
    else if (arg === '--manifest' && value !== undefined) {
      manifest = path.resolve(value);
      index += 1;
    } else if (arg === '--out' && value !== undefined) {
      out = path.resolve(value);
      index += 1;
    } else fail(`media: unknown argument ${String(arg)}`);
  }
  return { check, manifest, out };
}

const { check, manifest: manifestFile, out } = parseArgs(process.argv.slice(2));
const sourceDir = path.resolve(
  process.env.MEDIA_SOURCE_DIR ?? path.join(root, 'media', 'source'),
);

const ffmpeg = checkFfmpeg();
if (!ffmpeg.ok) fail(`media: ${ffmpeg.detail}. Fix: ${ffmpeg.fix}`);
if (!existsSync(manifestFile)) fail(`media: no manifest at ${manifestFile}`);

try {
  const manifest = readManifest(manifestFile);
  if (check) {
    const problems = checkManifest(manifest, { outDir: out, sourceDir });
    for (const problem of problems) console.error(`media: ${problem}`);
    console.log(
      `media:check ${String(manifest.loops.length)} loops, ${String(problems.length)} problems`,
    );
    process.exit(problems.length === 0 ? 0 : 1);
  }
  console.log(ffmpegVersionLine());
  const { written, stale } = renderManifest(manifest, {
    sourceDir,
    outDir: out,
    log: (line) => {
      console.log(line);
    },
  });
  for (const file of stale) console.log(`stale: ${file}`);
  console.log(
    `media: ${String(written.length)} files for ${String(manifest.loops.length)} loops`,
  );
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
