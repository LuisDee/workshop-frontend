import { describe, expect, test } from 'vitest';
import { renderShareImage, shareImageSvg } from '../../src/lib/share-image';
import { isWorkshop, parseWorkshop } from './support/workshops';

function workshopWith(title: string) {
  const workshop = parseWorkshop({
    zone: 'America/Los_Angeles',
    start: '2027-01-23T12:00:00',
    end: '2027-01-23T16:00:00',
    title,
  });
  if (!isWorkshop(workshop)) throw new Error('fixture workshop is invalid');
  return workshop;
}

const workshop = workshopWith('Heels & <Friends>');

describe('the share image', () => {
  test('is exactly this picture for a known workshop', () => {
    const text = (y: number, size: number, weight: number, line: string) =>
      `<text x="80" y="${String(y)}" font-family="sans-serif" font-size="${String(size)}" font-weight="${String(weight)}" fill="#ffffff">${line}</text>`;
    expect(shareImageSvg(workshopWith('Say "hi"'))).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="100%" height="100%" fill="#111111"/>' +
        text(280, 84, 700, 'Say &quot;hi&quot;') +
        text(
          380,
          40,
          400,
          'Saturday, January 23, 2027, 12:00\u2009\u2013\u20094:00 PM PST',
        ) +
        text(450, 40, 400, 'Hall') +
        '</svg>',
    );
  });

  test('carries the title, the date and the venue, escaped', () => {
    const svg = shareImageSvg(workshop);
    expect(svg).toContain('>Heels &amp; &lt;Friends&gt;</text>');
    expect(svg).toContain('>Hall</text>');
    expect(svg).toContain('January 23, 2027');
    expect(svg).toContain('width="1200" height="630"');
  });

  test('is a 1200 by 630 PNG', async () => {
    const png = await renderShareImage(workshop);
    expect([...png.subarray(0, 8)]).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
  });

  test('another title gives another picture', async () => {
    const other = await renderShareImage(workshopWith('Another'));
    expect(other.equals(await renderShareImage(workshop))).toBe(false);
  });
});
