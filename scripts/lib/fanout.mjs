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

/**
 * Run every task through the limiter, then run the solo ones one at a time
 * once nothing else is running. Results come back in the order of the items.
 * @template T, R
 * @param {T[]} items
 * @param {(item: T) => boolean} isSolo
 * @param {ReturnType<typeof limiter>} limit
 * @param {(item: T) => Promise<R>} task
 * @returns {Promise<R[]>}
 */
export async function runSolo(items, isSolo, limit, task) {
  /** @type {Map<T, R>} */
  const done = new Map();
  await Promise.all(
    items
      .filter((item) => !isSolo(item))
      .map(async (item) => {
        done.set(item, await limit(() => task(item)));
      }),
  );
  for (const item of items.filter(isSolo)) done.set(item, await task(item));
  return items.map((item) => /** @type {R} */ (done.get(item)));
}
