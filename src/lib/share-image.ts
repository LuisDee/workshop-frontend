import sharp from 'sharp';
import type { Workshop } from './content-schema';
import { SHARE_IMAGE } from './seo';
import { formatWhen } from './when';

const escapeXml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function shareImageSvg(
  workshop: Pick<Workshop, 'title' | 'start' | 'end' | 'venue'>,
): string {
  const { title, start, end, venue } = workshop;
  const lines = [
    { text: title, size: '84', y: '280', weight: '700' },
    { text: formatWhen(start, end), size: '40', y: '380', weight: '400' },
    { text: venue.name, size: '40', y: '450', weight: '400' },
  ];
  const text = lines
    .map(
      ({ text: line, size, y, weight }) =>
        `<text x="80" y="${y}" font-family="sans-serif" font-size="${size}" font-weight="${weight}" fill="#ffffff">${escapeXml(line)}</text>`,
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${String(SHARE_IMAGE.width)}" height="${String(SHARE_IMAGE.height)}"><rect width="100%" height="100%" fill="#111111"/>${text}</svg>`;
}

export function renderShareImage(
  workshop: Pick<Workshop, 'title' | 'start' | 'end' | 'venue'>,
): Promise<Buffer> {
  return sharp(Buffer.from(shareImageSvg(workshop)))
    .png()
    .toBuffer();
}
