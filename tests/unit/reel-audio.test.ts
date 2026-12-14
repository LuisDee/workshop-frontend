import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { probeStreams } from '../../scripts/video/ffmpeg.mjs';

const reel = 'public/media/reel';
const audioStreams = (file: string) =>
  probeStreams(path.join(reel, file)).filter((s) => s.codec_type === 'audio');

describe('the reel renditions', () => {
  test('the intro carries exactly one AAC soundtrack', () => {
    const audio = audioStreams('intro.h264.mp4');
    expect(audio).toHaveLength(1);
    expect(audio[0]?.codec_name).toBe('aac');
  });

  test('the background footage stays silent', () => {
    const loops = readdirSync(reel).filter(
      (name) => /^(hero|floor)\./.test(name) && name.endsWith('.mp4'),
    );
    expect(loops.length).toBeGreaterThan(0);
    for (const name of loops) expect(audioStreams(name)).toHaveLength(0);
  });
});
