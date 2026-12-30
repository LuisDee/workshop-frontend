/** The kinds whose intent the payment row's trigger writes into the outbox. */
export const TRIGGERED_KINDS = ['confirmation', 'organiser-notice'] as const;
export type TriggeredKind = (typeof TRIGGERED_KINDS)[number];

export const EMAIL_KINDS = [
  ...TRIGGERED_KINDS,
  'corrected-confirmation',
] as const;
export type EmailKind = (typeof EMAIL_KINDS)[number];

export const POLICY = {
  maxAttempts: 5,
  backoffSeconds: [60, 300, 900, 3600],
  leaseSeconds: 300,
  /** Resend keeps an idempotency key 24 hours. */
  retryWindowSeconds: 6 * 3600,
  maxAgeSeconds: 48 * 3600,
  sendTimeoutMs: 10_000,
  /**
   * How long after a first try another send may go under the same key: an hour
   * short of the 24 Resend holds it, so that it still drops a repeat.
   */
  providerKeySeconds: 23 * 3600,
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
  'email-corrected',
  'superseded',
  'key-expired',
] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

/**
 * What one email is about, beside its booking. A corrected confirmation is one
 * for each address, lower-cased, so the address is part of which email it is.
 * It is also where the email is sent: an address retyped in capitals must not
 * change a body already sent under one idempotency key.
 */
export type Subject =
  | { readonly kind: TriggeredKind }
  | { readonly kind: 'corrected-confirmation'; readonly address: string };

export interface TriggeredIntent {
  readonly sessionId: string;
  readonly kind: TriggeredKind;
  readonly createdAt: number;
}

export interface CorrectionIntent {
  readonly sessionId: string;
  readonly kind: 'corrected-confirmation';
  /** Empty when the email was cleared. */
  readonly address: string;
  /** When the edit was made. A confirmation's age is its payment's instead. */
  readonly editedAt: number;
}

export type Intent = TriggeredIntent | CorrectionIntent;

export type EmailLogEvent = Subject & {
  readonly sessionId: string;
  readonly seq: number;
  readonly event: EmailEvent;
  readonly at: number;
  readonly providerId: string | null;
  readonly reason: string | null;
};

export interface EmailStore {
  intents(): Promise<TriggeredIntent[]>;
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
