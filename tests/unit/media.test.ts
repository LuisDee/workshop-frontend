import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  checkFfmpeg,
  missingEncoders,
  probeStreams,
  probeVideoSize,
  versionProblem,
} from '../../scripts/video/ffmpeg.mjs';
import { parseManifest, readManifest } from '../../scripts/video/manifest.mjs';
import {
  checkManifest,
  checkOutput,
  checkPoster,
  renderManifest,
  sha256File,
} from '../../scripts/video/render.mjs';
import {
  POSTERS,
  RENDITIONS,
  sourcesFor,
  videoFile,
} from '../../scripts/video/renditions.mjs';

const SETUP_MS = 180_000;
const FULL_H264 = RENDITIONS.find(
  (row) => row.tier === 'full' && row.codec === 'h264',
);
if (FULL_H264 === undefined) throw new Error('no full h264 rendition');
const FULL_POSTER = POSTERS.find((poster) => poster.tier === 'full');
if (FULL_POSTER === undefined) throw new Error('no full poster');

function ffmpeg(args: string[]) {
  const result = spawnSync(
    'ffmpeg',
    ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...args],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) {
    throw new Error(`ffmpeg ${args.join(' ')} failed: ${result.stderr}`);
  }
}

function makeSource(file: string, size: string) {
  ffmpeg([
    '-f',
    'lavfi',
    '-i',
    `testsrc=size=${size}:rate=24:duration=2`,
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=2',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    file,
  ]);
}

function manifestFor(name: string, source: string, sha256: string) {
  return parseManifest(
    JSON.stringify({
      loops: [{ name, source, sha256, start: 0.5, length: 0.5 }],
    }),
  );
}

function hashTree(dir: string) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .map((file) => `${path.relative(dir, file)} ${sha256File(file)}`)
    .sort();
}

function probeField(file: string, field: string) {
  const result = spawnSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      `stream=${field}`,
      '-of',
      'csv=p=0',
      file,
    ],
    { encoding: 'utf8' },
  );
  return result.stdout.trim();
}

function codecsOf(file: string) {
  const level = Number(probeField(file, 'level'));
  const codec = probeField(file, 'codec_name');
  return codec === 'av1'
    ? `av01.0.${String(level).padStart(2, '0')}M.08`
    : `avc1.6400${level.toString(16).padStart(2, '0')}`;
}

const root = mkdtempSync(path.join(tmpdir(), 'media-test-'));
const sourceDir = path.join(root, 'source');
const outA = path.join(root, 'out-a');
const outB = path.join(root, 'out-b');
const outNarrow = path.join(root, 'out-narrow');
let sha = '';
let manifest = manifestFor('clip', 'clip.mp4', '0'.repeat(64));
let narrowManifest = manifest;
let stale: string[] = [];

beforeAll(() => {
  mkdirSync(sourceDir);
  makeSource(path.join(sourceDir, 'clip.mp4'), '720x1280');
  makeSource(path.join(sourceDir, 'narrow.mp4'), '400x704');
  sha = sha256File(path.join(sourceDir, 'clip.mp4'));
  manifest = manifestFor('clip', 'clip.mp4', sha);
  narrowManifest = manifestFor(
    'narrow',
    'narrow.mp4',
    sha256File(path.join(sourceDir, 'narrow.mp4')),
  );
  renderManifest(manifest, { sourceDir, outDir: outA });
  mkdirSync(path.join(outB, 'clip'), { recursive: true });
  writeFileSync(path.join(outB, 'clip', 'phone.av1.mp4.tmp'), 'half a file');
  writeFileSync(path.join(outB, 'other.tmp'), 'half a file');
  mkdirSync(path.join(outB, 'removed-loop'));
  writeFileSync(path.join(outB, 'removed-loop', 'phone.jpg'), 'old');
  stale = renderManifest(manifest, { sourceDir, outDir: outB }).stale;
  renderManifest(narrowManifest, { sourceDir, outDir: outNarrow });
}, SETUP_MS);

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('ffmpeg', () => {
  test('is installed, new enough and has the encoders the pipeline needs', () => {
    const result = checkFfmpeg();
    expect(result.detail).toMatch(/^ffmpeg version /);
    expect(result.ok).toBe(true);
  });

  test('a release older than 5.1 gets one clear line', () => {
    expect(
      versionProblem('ffmpeg', 'ffmpeg version 5.0.3 Copyright (c) 2000-2022'),
    ).toBe(
      'ffmpeg 5.0 is older than 5.1, the first release with libsvtav1 -crf and -svtav1-params',
    );
  });

  test.each([
    'ffmpeg version 5.1 Copyright',
    'ffmpeg version n6.1 Copyright',
    'ffmpeg version 6.1.1-3ubuntu5 Copyright',
    'ffmpeg version 8.1.2 Copyright',
  ])('accepts %s', (line) => {
    expect(versionProblem('ffmpeg', line)).toBe(null);
  });

  test('a build with no release number is refused', () => {
    expect(versionProblem('ffmpeg', 'ffmpeg version N-118345-gabc Copy')).toBe(
      'ffmpeg reports no release number: ffmpeg version N-118345-gabc Copy',
    );
  });

  test('names an encoder the build lacks', () => {
    const list =
      ' V....D libx264              libx264 H.264\n VFS..D mjpeg MJPEG\n';
    expect(missingEncoders(list)).toEqual(['libsvtav1']);
  });
});

describe('manifest', () => {
  test('the committed manifest parses', () => {
    expect(readManifest('media/manifest.json')).toEqual({ loops: [] });
  });

  const good = {
    name: 'hero',
    source: 'reel.mp4',
    sha256: 'a'.repeat(64),
    start: 20,
    length: 6,
  };

  test.each([
    ['an unknown key', { ...good, width: 720 }, /unknown key width/],
    ['a path in the source', { ...good, source: '../reel.mp4' }, /no path/],
    ['a windows path', { ...good, source: 'a\\reel.mp4' }, /no path/],
    ['a zero length', { ...good, length: 0 }, /length must be/],
    ['a negative length', { ...good, length: -1 }, /length must be/],
    ['a negative start', { ...good, start: -1 }, /start must be/],
    ['a short hash', { ...good, sha256: 'abc' }, /sha256 must be/],
    [
      'an upper case hash',
      { ...good, sha256: 'A'.repeat(64) },
      /sha256 must be/,
    ],
    ['a name with a slash', { ...good, name: 'a/b' }, /name must match/],
  ])('rejects %s', (_label, loop, message) => {
    expect(() => parseManifest(JSON.stringify({ loops: [loop] }))).toThrow(
      message,
    );
  });

  test('rejects two loops with one name and an unknown top level key', () => {
    expect(() =>
      parseManifest(JSON.stringify({ loops: [good, good] })),
    ).toThrow(/two loops are named hero/);
    expect(() =>
      parseManifest(JSON.stringify({ loops: [], extra: 1 })),
    ).toThrow(/unknown key extra/);
  });
});

describe('rendition table', () => {
  test('lists AV1 first and H.264 last for each tier', () => {
    expect(sourcesFor('phone').map((source) => source.file)).toEqual([
      'phone.av1.mp4',
      'phone.h264.mp4',
    ]);
    expect(sourcesFor('full').map((source) => source.file)).toEqual([
      'full.av1.mp4',
      'full.h264.mp4',
    ]);
  });

  test('every rendered file carries the codec string the table promises', () => {
    const rendered = RENDITIONS.map((row) => ({
      file: videoFile(row),
      promised: row.mime,
      actual: `video/mp4; codecs="${codecsOf(path.join(outA, 'clip', videoFile(row)))}"`,
    }));
    expect(rendered.map(({ actual }) => actual)).toEqual(
      rendered.map(({ promised }) => promised),
    );
  });
});

describe('render', () => {
  test('writes both tiers of both codecs and a poster per tier', () => {
    expect(readdirSync(path.join(outA, 'clip')).sort()).toEqual([
      'full.av1.mp4',
      'full.h264.mp4',
      'full.jpg',
      'phone.av1.mp4',
      'phone.h264.mp4',
      'phone.jpg',
    ]);
  });

  test('output width is the tier width when the source is wider', () => {
    const widths = [...RENDITIONS, ...POSTERS].map((row) => {
      const file = 'codec' in row ? videoFile(row) : row.file;
      return probeVideoSize(path.join(outA, 'clip', file)).width;
    });
    expect(widths).toEqual([540, 720, 540, 720, 540, 720]);
  });

  test('never upscales a source narrower than the tier', () => {
    const widths = readdirSync(path.join(outNarrow, 'narrow')).map(
      (file) => probeVideoSize(path.join(outNarrow, 'narrow', file)).width,
    );
    expect(widths).toEqual([400, 400, 400, 400, 400, 400]);
  });

  test('no output has an audio stream although the source has one', () => {
    const source = probeStreams(path.join(sourceDir, 'clip.mp4')).map(
      (stream) => stream.codec_type,
    );
    const outputs = readdirSync(path.join(outA, 'clip')).flatMap((file) =>
      probeStreams(path.join(outA, 'clip', file)).map(
        (stream) => stream.codec_type,
      ),
    );
    expect(source).toContain('audio');
    expect(outputs).toEqual(Array<string>(6).fill('video'));
  });

  test('a second run over the same manifest gives byte-identical files', () => {
    const second = hashTree(outB).filter(
      (line) => !line.startsWith('removed-loop'),
    );
    expect(second).toEqual(hashTree(outA));
  });

  test('a leftover .tmp file is deleted and the loops are still written', () => {
    const leftovers = readdirSync(outB, { recursive: true }).filter((name) =>
      String(name).endsWith('.tmp'),
    );
    expect(leftovers).toEqual([]);
  });

  test('a loop removed from the manifest is reported and kept', () => {
    expect(stale).toEqual([path.join(outB, 'removed-loop')]);
    expect(
      readFileSync(path.join(outB, 'removed-loop', 'phone.jpg'), 'utf8'),
    ).toBe('old');
  });

  test('refuses a source whose sha256 is not the manifest hash and writes nothing', () => {
    const out = path.join(root, 'out-refused');
    const wrong = manifestFor('clip', 'clip.mp4', 'f'.repeat(64));
    expect(() => renderManifest(wrong, { sourceDir, outDir: out })).toThrow(
      `media: clip: clip.mp4 has sha256 ${sha.slice(0, 12)}..., the manifest says ffffffffffff...`,
    );
    expect(existsSync(out)).toBe(false);
  });

  test('a render that ends over budget throws and names the file', () => {
    const out = path.join(root, 'out-heavy');
    expect(() =>
      renderManifest(manifest, { sourceDir, outDir: out, budgetBytes: 1000 }),
    ).toThrow(/phone\.av1\.mp4 is \d+ B, over its budget of 1000 B/);
  }, 30_000);

  test('refuses a missing source with one line', () => {
    const missing = manifestFor('gone', 'gone.mp4', sha);
    expect(() =>
      renderManifest(missing, { sourceDir, outDir: path.join(root, 'out-x') }),
    ).toThrow(`media: gone: gone.mp4 not found in ${sourceDir}`);
  });
});

describe('check', () => {
  test('passes the rendered files without the source', () => {
    expect(
      checkManifest(manifest, {
        outDir: outA,
        sourceDir: path.join(root, 'no-source-here'),
      }),
    ).toEqual([]);
  });

  test('fails an output that has an audio stream', () => {
    const file = path.join(root, 'with-audio.mp4');
    ffmpeg([
      '-i',
      path.join(outA, 'clip', 'full.h264.mp4'),
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=1',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-shortest',
      file,
    ]);
    expect(checkOutput(file, FULL_H264)).toEqual([
      `${file} has an audio stream`,
    ]);
  });

  test('fails an output that is over its budget', () => {
    const file = path.join(outA, 'clip', 'full.h264.mp4');
    const bytes = statSync(file).size;
    expect(checkOutput(file, FULL_H264, { budgetBytes: 1000 })).toEqual([
      `${file} is ${String(bytes)} B, over its budget of 1000 B`,
    ]);
  });

  test('fails an output that is wider than its source', () => {
    const file = path.join(outA, 'clip', 'full.h264.mp4');
    expect(checkOutput(file, FULL_H264, { sourceWidth: 540 })).toEqual([
      `${file} is 720 wide, wider than its limit of 540`,
    ]);
  });

  test('fails a loop whose poster is missing', () => {
    const copy = path.join(root, 'out-no-poster');
    cpSync(outA, copy, { recursive: true });
    rmSync(path.join(copy, 'clip', 'phone.jpg'));
    expect(checkManifest(manifest, { outDir: copy, sourceDir })).toEqual([
      `${path.join(copy, 'clip', 'phone.jpg')} is missing`,
    ]);
  });

  test('fails a poster that is not a JPEG or is over budget', () => {
    const file = path.join(outA, 'clip', 'full.jpg');
    const poster = FULL_POSTER;
    expect(checkPoster(file, { ...poster, budgetBytes: 100 })).toEqual([
      `${file} is ${String(statSync(file).size)} B, over its budget of 100 B`,
    ]);
    const notJpeg = path.join(outA, 'clip', 'full.h264.mp4');
    expect(checkPoster(notJpeg, poster)).toContain(`${notJpeg} is not a JPEG`);
  });

  test('fails a rendition whose file is missing', () => {
    const file = path.join(root, 'nothing.mp4');
    expect(checkOutput(file, FULL_H264)).toEqual([`${file} is missing`]);
  });
});
