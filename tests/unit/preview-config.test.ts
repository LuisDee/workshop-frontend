import { describe, expect, it } from 'vitest';
import config from '../../cloudflare.config';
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
