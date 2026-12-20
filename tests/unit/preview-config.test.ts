import { describe, expect, it } from 'vitest';
import config from '../../cloudflare.config';

interface Context {
  isPreview: boolean;
  mode: string | undefined;
}

// `cf previews deploy` evaluates cloudflare.config.ts with isPreview set, then
// refuses the upload when `worker.triggers` has any entry. A preview has no cron.
const resolve = (ctx: Context) => config(ctx);

describe('cloudflare.config.ts as cf evaluates it', () => {
  it('declares no trigger for a preview, so cf previews deploy accepts the upload', () => {
    const triggers = resolve({ isPreview: true, mode: 'production' }).worker
      .triggers;
    expect(triggers).toHaveLength(0);
  });

  it('keeps the one-minute cron for the production deploy', () => {
    const triggers = resolve({ isPreview: false, mode: 'production' }).worker
      .triggers;
    expect(JSON.stringify(triggers)).toContain('* * * * *');
    expect(triggers).toHaveLength(1);
  });
});
