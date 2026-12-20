export const EMAIL_KIND = 'confirmation' as const;
export type EmailKind = typeof EMAIL_KIND;

/**
 * Every number the outbox uses, in one place. `docs/decisions/email.md` says
 * why each value was chosen.
 */
export const POLICY = {
  /** Attempts before the email is marked failed. */
  maxAttempts: 5,
  /** Seconds to wait after failed attempt 1, 2, 3 and 4. */
  backoffSeconds: [60, 300, 900, 3600],
  /** A claim with no outcome this old is stale, so another run may take over. */
  leaseSeconds: 300,
  /** No retry starts later than this after the first claim. Resend keeps an idempotency key 24 hours. */
  retryWindowSeconds: 6 * 3600,
  /** A first attempt for a payment older than this becomes skipped, reason too-old. */
  maxAgeSeconds: 48 * 3600,
  /** The provider call gives up after this long and counts as a retryable failure. */
  sendTimeoutMs: 10_000,
} as const;

export const EMAIL_EVENTS = [
  'claimed',
  'sent',
  'retry',
  'failed',
  'skipped',
] as const;
export type EmailEvent = (typeof EMAIL_EVENTS)[number];

export const SKIP_REASONS = [
  'refunded',
  'disputed',
  'no-address',
  'invalid-address',
  'other-product',
  'too-old',
] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

/** One row of `email_outbox`: the intent to email, written beside the payment row. */
export interface Intent {
  readonly sessionId: string;
  readonly kind: EmailKind;
  readonly createdAt: number;
}

/** One row of `email_log`. Seconds since the epoch. `seq` counts rows per (sessionId, kind) from 1. */
export interface EmailLogEvent {
  readonly sessionId: string;
  readonly kind: EmailKind;
  readonly seq: number;
  readonly event: EmailEvent;
  readonly at: number;
  readonly providerId: string | null;
  /** A short code. Never an address, a name or a key. */
  readonly reason: string | null;
}

export interface EmailStore {
  intents(): Promise<Intent[]>;
  events(): Promise<EmailLogEvent[]>;
  /** Insert one row. `taken` when that (sessionId, kind, seq) already exists. The only write. */
  append(event: EmailLogEvent): Promise<'inserted' | 'taken'>;
}

export interface EmailMessage {
  readonly to: string;
  readonly subject: string;
  readonly html: string;
  readonly text: string;
  /** Same value for every attempt at one email. */
  readonly idempotencyKey: string;
}

export type SendResult =
  | { readonly ok: true; readonly providerId: string }
  | {
      readonly ok: false;
      readonly retryable: boolean;
      /** A short code such as `http-503` or `timeout`. Never an address or a key. */
      readonly reason: string;
    };

/** `send` never throws. A network error, a timeout and a bad answer come back as `ok: false`. */
export interface EmailSender {
  send(message: EmailMessage): Promise<SendResult>;
}

export type EmailMode = 'off' | 'resend' | 'catcher';

export interface DrainReport {
  readonly sent: number;
  readonly retried: number;
  readonly failed: number;
  readonly skipped: number;
  readonly lost: number;
}
