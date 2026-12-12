/**
 * @typedef {{ key: string; why: string }} Phone
 */

/** @type {readonly Phone[]} */
export const IPHONES = [
  { key: 'iPhone 17e', why: 'smallest common iPhone, 390 wide and 651 tall' },
  { key: 'iPhone 17', why: 'standard iPhone, 402 wide and 681 tall' },
  { key: 'iPhone 17 Pro Max', why: 'largest iPhone, 440 wide and 763 tall' },
];

/** @type {readonly Phone[]} */
export const ANDROIDS = [
  { key: 'Galaxy S24', why: 'Android on Chromium, 360 wide and 780 tall' },
];

export const IN_APP_HEIGHT_CUT = 32;

/** @param {string} key */
export function slugOf(key) {
  return key.toLowerCase().replaceAll(' ', '-');
}
