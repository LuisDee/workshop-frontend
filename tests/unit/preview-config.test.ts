import { describe, expect, it } from 'vitest';
import config, { LIVE_DOMAINS } from '../../cloudflare.config';
import { RECONCILE_CRON } from '../../src/record/cron';
import {
  PRODUCTION_DATABASE_NAME,
  SANDBOX_DATABASE_ID,
} from '../../src/record/databases';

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

  it('keeps both crons for the production deploy', () => {
    const triggers = resolve({ isPreview: false, mode: 'production' }).worker
      .triggers;
    const text = JSON.stringify(triggers);
    expect(text).toContain('* * * * *');
    expect(text).toContain(RECONCILE_CRON);
    expect(triggers).toHaveLength(2);
  });

  it('hands the reconcile schedule to the Worker as a variable, for a preview and for production', () => {
    for (const isPreview of [true, false]) {
      const bound = resolve({ isPreview, mode: 'production' }).worker.env
        .RECONCILE_CRON;
      expect(bound).toMatchObject({ type: 'text', value: RECONCILE_CRON });
    }
  });

  it('binds a preview to the sandbox database by id and never by the production name', () => {
    const db = JSON.stringify(
      resolve({ isPreview: true, mode: 'production' }).worker.env.DB,
    );
    expect(db).toContain(SANDBOX_DATABASE_ID);
    expect(db).not.toContain(PRODUCTION_DATABASE_NAME);
    expect(JSON.parse(db)).not.toHaveProperty('name');
  });

  it('binds production to workshop-payments by name and never to the sandbox id', () => {
    const db = JSON.stringify(
      resolve({ isPreview: false, mode: 'production' }).worker.env.DB,
    );
    expect(db).toContain('"name":"workshop-payments"');
    expect(db).not.toContain(SANDBOX_DATABASE_ID);
  });

  it('asks the real site for its environment and Stripe account as secrets, and leaves a preview to its secrets file', () => {
    const live = resolve({ isPreview: false, mode: 'production' }).worker.env;
    expect(live).toMatchObject({
      APP_ENV: { type: 'secret' },
      STRIPE_ACCOUNT_ID: { type: 'secret' },
    });
    const preview = resolve({ isPreview: true, mode: 'production' }).worker.env;
    expect(Object.keys(preview)).not.toContain('APP_ENV');
    expect(Object.keys(preview)).not.toContain('STRIPE_ACCOUNT_ID');
  });

  it('gives no build a value for its environment, because cf hands text bindings to the build too', () => {
    for (const isPreview of [true, false]) {
      const env: Record<string, { type: string }> = resolve({
        isPreview,
        mode: 'production',
      }).worker.env;
      const texts = Object.entries(env)
        .filter(([, binding]) => binding.type === 'text')
        .map(([name]) => name);
      expect(texts).toEqual(['RECONCILE_CRON']);
    }
  });

  it('serves the real site on its own addresses and gives a preview none', () => {
    const live = resolve({ isPreview: false, mode: 'production' }).worker;
    expect(live).toMatchObject({ domains: LIVE_DOMAINS });
    expect(LIVE_DOMAINS).toEqual(['stephxdeja.com', 'www.stephxdeja.com']);
    const preview = resolve({ isPreview: true, mode: 'production' }).worker;
    expect(Object.keys(preview)).not.toContain('domains');
  });

  it('declares the four email settings as secrets for a preview and for production, and no reply-to or catcher address', () => {
    for (const isPreview of [true, false]) {
      const env = resolve({ isPreview, mode: 'production' }).worker.env;
      for (const name of [
        'EMAIL_MODE',
        'EMAIL_FROM',
        'RESEND_API_KEY',
        'ORGANISER_EMAILS',
      ]) {
        expect(env[name as keyof typeof env]).toMatchObject({
          type: 'secret',
        });
      }
      expect(Object.keys(env)).not.toContain('EMAIL_REPLY_TO');
      expect(Object.keys(env)).not.toContain('MAILPIT_URL');
    }
  });
});
