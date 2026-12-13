/**
 * @typedef {'avif' | 'webp' | 'jpg' | 'png' | 'gif'} ImageFormat
 * @typedef {Record<ImageFormat, { budgetBytes: number }>} ImageBudgets
 */

/** @type {ImageBudgets} */
export const IMAGE_BUDGETS = {
  avif: { budgetBytes: 150_000 },
  webp: { budgetBytes: 150_000 },
  jpg: { budgetBytes: 150_000 },
  png: { budgetBytes: 150_000 },
  gif: { budgetBytes: 150_000 },
};
