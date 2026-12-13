import type { World } from './types';

const worlds = new Map<string, Promise<World>>();

/** One world per browser context and workshop, made on first use. */
export function worldFor(
  key: string,
  make: () => Promise<World>,
): Promise<World> {
  const known = worlds.get(key);
  if (known !== undefined) return known;
  const made = make();
  worlds.set(key, made);
  made.catch(() => worlds.delete(key));
  return made;
}

export function forget(key: string): void {
  worlds.delete(key);
}
