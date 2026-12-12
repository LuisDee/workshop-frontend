/**
 * @typedef {'phone' | 'full'} Tier
 * @typedef {'av1' | 'h264'} Codec
 * @typedef {{
 *   tier: Tier;
 *   codec: Codec;
 *   width: number;
 *   crf: number;
 *   budgetBytes: number;
 *   extension: string;
 *   mime: string;
 * }} Rendition
 * @typedef {{
 *   tier: Tier;
 *   width: number;
 *   quality: number;
 *   budgetBytes: number;
 *   file: string;
 * }} Poster
 */

/**
 * The only place codec settings live. Budgets are for a loop of at most 6 s.
 * They come from the measured table in docs/decisions/media.md.
 * The order is the order of the `<source>` elements: AV1 first, H.264 last.
 * @type {readonly Rendition[]}
 */
export const RENDITIONS = [
  {
    tier: 'phone',
    codec: 'av1',
    width: 540,
    crf: 40,
    budgetBytes: 400_000,
    extension: 'av1.mp4',
    mime: 'video/mp4; codecs="av01.0.04M.08"',
  },
  {
    tier: 'full',
    codec: 'av1',
    width: 720,
    crf: 40,
    budgetBytes: 560_000,
    extension: 'av1.mp4',
    mime: 'video/mp4; codecs="av01.0.05M.08"',
  },
  {
    tier: 'phone',
    codec: 'h264',
    width: 540,
    crf: 28,
    budgetBytes: 600_000,
    extension: 'h264.mp4',
    mime: 'video/mp4; codecs="avc1.64001f"',
  },
  {
    tier: 'full',
    codec: 'h264',
    width: 720,
    crf: 28,
    budgetBytes: 960_000,
    extension: 'h264.mp4',
    mime: 'video/mp4; codecs="avc1.64001f"',
  },
];

/** @type {readonly Poster[]} */
export const POSTERS = [
  {
    tier: 'phone',
    width: 540,
    quality: 6,
    budgetBytes: 50_000,
    file: 'phone.jpg',
  },
  {
    tier: 'full',
    width: 720,
    quality: 6,
    budgetBytes: 70_000,
    file: 'full.jpg',
  },
];

/** @param {Rendition} rendition */
export function videoFile(rendition) {
  return `${rendition.tier}.${rendition.extension}`;
}

/**
 * The `<source>` elements for one tier, in the order a page should list them.
 * @param {Tier} tier
 */
export function sourcesFor(tier) {
  return RENDITIONS.filter((row) => row.tier === tier).map((row) => ({
    file: videoFile(row),
    type: row.mime,
  }));
}
