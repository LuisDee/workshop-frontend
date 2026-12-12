import { spawnSync } from 'node:child_process';

/**
 * @typedef {{ ok: boolean; detail: string; fix: string }} CheckResult
 * @typedef {{
 *   codec_type: string;
 *   codec_name: string;
 *   width?: number;
 *   height?: number;
 * }} Stream
 */

/**
 * ffmpeg 5.1 is the first release with libsvtav1 `-crf` and `-svtav1-params`
 * (FFmpeg commits 1dddb930a and c33b40488, both after n5.0 and inside n5.1).
 */
export const MIN_FFMPEG = { major: 5, minor: 1 };
export const REQUIRED_ENCODERS = ['libsvtav1', 'libx264', 'mjpeg'];

const FIX = 'install ffmpeg 5.1 or newer with libsvtav1 and libx264';

/**
 * @param {string} tool
 * @param {readonly string[]} args
 */
export function run(tool, args) {
  return spawnSync(tool, [...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

/**
 * Pure. Returns the reason a version line is not good enough, or null.
 * @param {string} tool
 * @param {string} versionLine
 * @returns {string | null}
 */
export function versionProblem(tool, versionLine) {
  const match = /^\S+ version n?(\d+)\.(\d+)/.exec(versionLine);
  if (match === null) {
    return `${tool} reports no release number: ${versionLine.slice(0, 60)}`;
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const { major: wantMajor, minor: wantMinor } = MIN_FFMPEG;
  if (major < wantMajor || (major === wantMajor && minor < wantMinor)) {
    return `${tool} ${String(major)}.${String(minor)} is older than ${String(wantMajor)}.${String(wantMinor)}, the first release with libsvtav1 -crf and -svtav1-params`;
  }
  return null;
}

/**
 * Pure. Names the required encoders that `ffmpeg -encoders` does not list.
 * @param {string} encoderList
 */
export function missingEncoders(encoderList) {
  return REQUIRED_ENCODERS.filter(
    (name) => !new RegExp(`^\\s*V\\S*\\s+${name}\\s`, 'm').test(encoderList),
  );
}

/** @returns {CheckResult} */
export function checkFfmpeg() {
  for (const tool of ['ffmpeg', 'ffprobe']) {
    const result = run(tool, ['-version']);
    if (result.error !== undefined || result.status !== 0) {
      return { ok: false, detail: `${tool} is not installed`, fix: FIX };
    }
    const firstLine = result.stdout.split('\n')[0] ?? '';
    const problem = versionProblem(tool, firstLine);
    if (problem !== null) return { ok: false, detail: problem, fix: FIX };
  }
  const encoders = run('ffmpeg', ['-hide_banner', '-encoders']);
  const missing = missingEncoders(encoders.stdout);
  if (missing.length > 0) {
    return {
      ok: false,
      detail: `ffmpeg has no ${missing.join(' or ')} encoder`,
      fix: FIX,
    };
  }
  return { ok: true, detail: ffmpegVersionLine(), fix: '' };
}

export function ffmpegVersionLine() {
  return run('ffmpeg', ['-version']).stdout.split('\n')[0] ?? 'ffmpeg';
}

/**
 * @param {string} file
 * @returns {Stream[]}
 */
export function probeStreams(file) {
  const result = run('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'stream=codec_type,codec_name,width,height',
    '-of',
    'json',
    file,
  ]);
  if (result.status !== 0) {
    const reason = result.stderr.trim().split('\n')[0] ?? 'ffprobe failed';
    throw new Error(`ffprobe cannot read ${file}: ${reason}`);
  }
  /** @type {unknown} */
  const raw = JSON.parse(result.stdout);
  const parsed = /** @type {{ streams?: Stream[] }} */ (raw);
  return parsed.streams ?? [];
}

/**
 * @param {string} file
 * @returns {{ width: number; height: number }}
 */
export function probeVideoSize(file) {
  const video = probeStreams(file).find((s) => s.codec_type === 'video');
  if (video?.width === undefined || video.height === undefined) {
    throw new Error(`${file} has no video stream`);
  }
  return { width: video.width, height: video.height };
}
