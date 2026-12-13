import process from 'node:process';

const LOCAL_DEFAULT = 2;

/**
 * @param {number} ci
 * @returns {number}
 */
export function fanout(ci) {
  if (process.env.CI) return ci;
  const asked = process.env.HEAVY_FANOUT ?? '';
  return /^[1-9]\d*$/.test(asked) ? Number(asked) : LOCAL_DEFAULT;
}

/**
 * @param {number} limit
 * @returns {<T>(task: () => Promise<T>) => Promise<T>}
 */
export function limiter(limit) {
  let live = 0;
  /** @type {(() => void)[]} */
  const waiting = [];
  return async (task) => {
    if (live >= limit) {
      await new Promise((resolve) => {
        waiting.push(() => {
          resolve(undefined);
        });
      });
    } else {
      live += 1;
    }
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else live -= 1;
    }
  };
}
