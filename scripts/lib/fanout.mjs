import process from 'node:process';

const LOCAL_DEFAULT = 2;

/**
 * How many inner jobs a script may run at once. CI keeps `ci`; a laptop runs
 * HEAVY_FANOUT jobs, or two, because each heavy run already holds a slot.
 * @param {number} ci the number CI runs today
 * @returns {number}
 */
export function fanout(ci) {
  if (process.env.CI) return ci;
  const asked = Number(process.env.HEAVY_FANOUT);
  return Number.isInteger(asked) && asked > 0 ? asked : LOCAL_DEFAULT;
}

/**
 * Run tasks at most `limit` at a time, in the order they were asked for.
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
