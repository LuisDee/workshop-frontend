export const EMAIL_KINDS = ['confirmation', 'organiser-notice'] as const;
export type EmailKind = (typeof EMAIL_KINDS)[number];

export const POLICY = {
  maxAttempts: 5,
  backoffSeconds: [60, 300, 900, 3600],
  leaseSeconds: 300,
  /** Resend keeps an idempotency key 24 hours. */
  retryWindowSeconds: 6 * 3600,
  maxAgeSeconds: 48 * 3600,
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
  'no-recipients',
  'before-notice',
] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

export interface Intent {
  readonly sessionId: string;
  readonly kind: EmailKind;
  readonly createdAt: number;
}

export interface EmailLogEvent {
  readonly sessionId: string;
  readonly kind: EmailKind;
  readonly seq: number;
  readonly event: EmailEvent;
  readonly at: number;
  readonly providerId: string | null;
  readonly reason: string | null;
}

export interface EmailStore {
  intents(): Promise<Intent[]>;
  events(): Promise<EmailLogEvent[]>;
  append(event: EmailLogEvent): Promise<'inserted' | 'taken'>;
}

export interface EmailMessage {
  readonly to: readonly string[];
  readonly subject: string;
  readonly html: string;
  readonly text: string;
  readonly idempotencyKey: string;
}

export type SendResult =
  | { readonly ok: true; readonly providerId: string }
  | {
      readonly ok: false;
      readonly retryable: boolean;
      readonly reason: string;
    };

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
