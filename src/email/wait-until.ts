export type WaitUntil = (work: Promise<unknown>) => void;

/**
 * The Cloudflare adapter puts the Worker's execution context at
 * `Astro.locals.cfContext`. This reads its `waitUntil` once, at the edge, and
 * answers undefined when the context is not there (a dev server, a test), so
 * the caller can run without it instead of throwing after the response.
 */
export function waitUntilFrom(locals: unknown): WaitUntil | undefined {
  if (typeof locals !== 'object' || locals === null) return undefined;
  const context: unknown = (locals as { cfContext?: unknown }).cfContext;
  if (typeof context !== 'object' || context === null) return undefined;
  const wait: unknown = (context as { waitUntil?: unknown }).waitUntil;
  if (typeof wait !== 'function') return undefined;
  return (work) => {
    (wait as WaitUntil).call(context, work);
  };
}
