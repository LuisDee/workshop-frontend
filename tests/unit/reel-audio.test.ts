import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { probeStreams } from '../../scripts/video/ffmpeg.mjs';

const film = 'public/media/film';
const audioStreams = (file: string) =>
  probeStreams(path.join(film, file)).filter((s) => s.codec_type === 'audio');

describe('the film clips', () => {
  test('all four are there', () => {
    const clips = readdirSync(film).filter((name) => name.endsWith('.mp4'));
    expect(clips.sort()).toEqual([
      'floor.h264.mp4',
      'heels.h264.mp4',
      'hero.h264.mp4',
      'reel.h264.mp4',
    ]);
  });

  test('every clip is silent', () => {
    for (const name of readdirSync(film).filter((n) => n.endsWith('.mp4'))) {
      expect(audioStreams(name)).toHaveLength(0);
    }
  });

  test('every clip is H.264 and has a poster', () => {
    for (const name of readdirSync(film).filter((n) => n.endsWith('.mp4'))) {
      const video = probeStreams(path.join(film, name)).find(
        (s) => s.codec_type === 'video',
      );
      expect(video?.codec_name).toBe('h264');
      const poster = name.replace('.h264.mp4', '.poster.jpg');
      expect(readdirSync(film)).toContain(poster);
    }
  });
});
