import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import path from 'node:path';
import { probeStreams, probeVideoSize, run } from './ffmpeg.mjs';
import { POSTERS, RENDITIONS, videoFile } from './renditions.mjs';

/**
 * @typedef {import('./manifest.mjs').Loop} Loop
 * @typedef {import('./manifest.mjs').Manifest} Manifest
 * @typedef {import('./renditions.mjs').Rendition} Rendition
 * @typedef {import('./renditions.mjs').Poster} Poster
 * @typedef {{ written: string[]; stale: string[] }} RenderResult
 */

/**
 * Every flag here sits after `-i`. libvpx changed its bytes on every run when
 * `-fflags +bitexact` sat before `-i`. Bytes are stable only for one ffmpeg
 * and encoder build on one machine.
 */
const DETERMINISTIC = [
  '-map_metadata',
  '-1',
  '-map_chapters',
  '-1',
  '-fflags',
  '+bitexact',
  '-flags:v',
  '+bitexact',
  '-threads',
  '1',
];

/** @param {number} width */
function evenDown(width) {
  return Math.floor(width / 2) * 2;
}

/**
 * Never upscale: the target is the tier width or the source width, whichever
 * is smaller, rounded down to an even number for yuv420p.
 * @param {number} tierWidth
 * @param {number} sourceWidth
 */
export function targetWidth(tierWidth, sourceWidth) {
  return evenDown(Math.min(tierWidth, sourceWidth));
}

/** @param {Rendition} row */
function codecArgs(row) {
  return row.codec === 'av1'
    ? [
        '-c:v',
        'libsvtav1',
        '-preset',
        '6',
        '-crf',
        String(row.crf),
        '-svtav1-params',
        'lp=1',
      ]
    : ['-c:v', 'libx264', '-preset', 'slow', '-crf', String(row.crf)];
}

/**
 * @param {Rendition} row
 * @param {{ source: string; loop: Loop; width: number; out: string }} job
 */
export function videoArgs(row, { source, loop, width, out }) {
  return [
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    '-y',
    '-ss',
    String(loop.start),
    '-t',
    String(loop.length),
    '-i',
    source,
    '-vf',
    `scale=${String(width)}:-2`,
    ...codecArgs(row),
    '-pix_fmt',
    'yuv420p',
    '-an',
    ...DETERMINISTIC,
    '-movflags',
    '+faststart',
    '-f',
    'mp4',
    out,
  ];
}

/**
 * @param {Poster} poster
 * @param {{ source: string; loop: Loop; width: number; out: string }} job
 */
export function posterArgs(poster, { source, loop, width, out }) {
  return [
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    '-y',
    '-ss',
    String(loop.start),
    '-i',
    source,
    '-frames:v',
    '1',
    '-vf',
    `scale=${String(width)}:-2`,
    '-c:v',
    'mjpeg',
    '-q:v',
    String(poster.quality),
    '-pix_fmt',
    'yuvj420p',
    '-an',
    ...DETERMINISTIC,
    '-f',
    'image2',
    '-update',
    '1',
    out,
  ];
}

/** @param {string} file */
export function sha256File(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/** @param {string} dir */
function removeLeftoverTmp(dir) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) removeLeftoverTmp(full);
    else if (entry.name.endsWith('.tmp')) rmSync(full);
  }
}

/**
 * Write to `<final>.tmp`, check the width ffprobe sees, then rename. A crash
 * leaves the old file or the new file, never half of one.
 * @param {string[]} args built with `out` set to the temporary file
 * @param {string} tmp
 * @param {string} final
 * @param {number} width
 */
function encodeInto(args, tmp, final, width) {
  const result = run('ffmpeg', args);
  if (result.status !== 0) {
    rmSync(tmp, { force: true });
    const tail = result.stderr.trim().split('\n').slice(-3).join(' | ');
    throw new Error(`media: ffmpeg failed for ${final}: ${tail}`);
  }
  const got = probeVideoSize(tmp).width;
  if (got !== width) {
    rmSync(tmp, { force: true });
    throw new Error(
      `media: ${final} came out ${String(got)} wide, wanted ${String(width)}`,
    );
  }
  renameSync(tmp, final);
}

/**
 * @param {Loop} loop
 * @param {string} sourceDir
 */
function verifiedSource(loop, sourceDir) {
  const source = path.join(sourceDir, loop.source);
  if (!existsSync(source)) {
    throw new Error(
      `media: ${loop.name}: ${loop.source} not found in ${sourceDir}`,
    );
  }
  const got = sha256File(source);
  if (got !== loop.sha256) {
    throw new Error(
      `media: ${loop.name}: ${loop.source} has sha256 ${got.slice(0, 12)}..., the manifest says ${loop.sha256.slice(0, 12)}...`,
    );
  }
  return source;
}

/**
 * @param {Manifest} manifest
 * @param {{ sourceDir: string; outDir: string; log?: (line: string) => void }} options
 * @returns {RenderResult}
 */
export function renderManifest(manifest, { sourceDir, outDir, log }) {
  const sources = manifest.loops.map((loop) => verifiedSource(loop, sourceDir));
  removeLeftoverTmp(outDir);
  /** @type {string[]} */
  const written = [];
  manifest.loops.forEach((loop, index) => {
    const source = sources[index] ?? '';
    const sourceWidth = probeVideoSize(source).width;
    const loopDir = path.join(outDir, loop.name);
    mkdirSync(loopDir, { recursive: true });
    for (const row of RENDITIONS) {
      const width = targetWidth(row.width, sourceWidth);
      const final = path.join(loopDir, videoFile(row));
      const tmp = `${final}.tmp`;
      encodeInto(
        videoArgs(row, { source, loop, width, out: tmp }),
        tmp,
        final,
        width,
      );
      written.push(final);
      log?.(summary(final, width, row.budgetBytes));
    }
    for (const poster of POSTERS) {
      const width = targetWidth(poster.width, sourceWidth);
      const final = path.join(loopDir, poster.file);
      const tmp = `${final}.tmp`;
      encodeInto(
        posterArgs(poster, { source, loop, width, out: tmp }),
        tmp,
        final,
        width,
      );
      written.push(final);
      log?.(summary(final, width, poster.budgetBytes));
    }
  });
  const known = new Set(manifest.loops.map((loop) => loop.name));
  const stale = existsSync(outDir)
    ? readdirSync(outDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && !known.has(entry.name))
        .map((entry) => path.join(outDir, entry.name))
    : [];
  return { written, stale };
}

/**
 * @param {string} file
 * @param {number} width
 * @param {number} budget
 */
function summary(file, width, budget) {
  const bytes = statSync(file).size;
  return `${file} ${String(width)} wide ${String(bytes)} B of ${String(budget)}`;
}

/**
 * Problems with one rendered clip, as one line each. An empty list passes.
 * @param {string} file
 * @param {Rendition} row
 * @param {{ sourceWidth?: number; budgetBytes?: number }} [limits]
 * @returns {string[]}
 */
export function checkOutput(file, row, { sourceWidth, budgetBytes } = {}) {
  if (!existsSync(file)) return [`${file} is missing`];
  /** @type {string[]} */
  const problems = [];
  const streams = probeStreams(file);
  const video = streams.filter((s) => s.codec_type === 'video');
  if (streams.some((s) => s.codec_type === 'audio')) {
    problems.push(`${file} has an audio stream`);
  }
  if (video.length !== 1) {
    problems.push(
      `${file} has ${String(video.length)} video streams, wanted 1`,
    );
  }
  const first = video[0];
  if (first?.codec_name !== undefined && first.codec_name !== row.codec) {
    problems.push(`${file} is ${first.codec_name}, wanted ${row.codec}`);
  }
  const widest = Math.min(row.width, sourceWidth ?? row.width);
  if (first?.width !== undefined && first.width > widest) {
    problems.push(
      `${file} is ${String(first.width)} wide, wider than its limit of ${String(widest)}`,
    );
  }
  const budget = budgetBytes ?? row.budgetBytes;
  const bytes = statSync(file).size;
  if (bytes > budget) {
    problems.push(
      `${file} is ${String(bytes)} B, over its budget of ${String(budget)} B`,
    );
  }
  return problems;
}

/**
 * @param {string} file
 * @param {Poster} poster
 * @param {{ sourceWidth?: number }} [limits]
 * @returns {string[]}
 */
export function checkPoster(file, poster, { sourceWidth } = {}) {
  if (!existsSync(file)) return [`${file} is missing`];
  /** @type {string[]} */
  const problems = [];
  const video = probeStreams(file).find((s) => s.codec_type === 'video');
  const widest = Math.min(poster.width, sourceWidth ?? poster.width);
  if (video?.codec_name !== 'mjpeg') {
    problems.push(`${file} is not a JPEG`);
  }
  if (video?.width !== undefined && video.width > widest) {
    problems.push(
      `${file} is ${String(video.width)} wide, wider than its limit of ${String(widest)}`,
    );
  }
  const bytes = statSync(file).size;
  if (bytes > poster.budgetBytes) {
    problems.push(
      `${file} is ${String(bytes)} B, over its budget of ${String(poster.budgetBytes)} B`,
    );
  }
  return problems;
}

/**
 * @param {Manifest} manifest
 * @param {{ outDir: string; sourceDir: string }} options
 * @returns {string[]}
 */
export function checkManifest(manifest, { outDir, sourceDir }) {
  /** @type {string[]} */
  const problems = [];
  for (const loop of manifest.loops) {
    const source = path.join(sourceDir, loop.source);
    const sourceWidth = existsSync(source)
      ? probeVideoSize(source).width
      : undefined;
    const loopDir = path.join(outDir, loop.name);
    const limits = sourceWidth === undefined ? {} : { sourceWidth };
    for (const row of RENDITIONS) {
      problems.push(
        ...checkOutput(path.join(loopDir, videoFile(row)), row, limits),
      );
    }
    for (const poster of POSTERS) {
      problems.push(
        ...checkPoster(path.join(loopDir, poster.file), poster, limits),
      );
    }
  }
  return problems;
}
