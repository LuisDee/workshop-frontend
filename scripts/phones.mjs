/** @type {readonly string[]} */
export const IPHONES = ['iPhone 17e', 'iPhone 17', 'iPhone 17 Pro Max'];

/** @type {readonly string[]} */
export const ANDROIDS = ['Galaxy S24'];

export const IN_APP_HEIGHT_CUT = 32;

/** @param {string} key */
export function slugOf(key) {
  return key.toLowerCase().replaceAll(' ', '-');
}
