import type { Site, Workshop } from '../lib/content-schema';
import type { PaymentRow } from '../record/row';
import type { EmailAddress } from './config';
import { POLICY, type EmailKind, type SkipReason } from './ports';
import {
  renderConfirmation,
  renderOrganiserNotice,
  type RenderedEmail,
} from './render';

const MAX_ADDRESS = 254;
const MAX_LOCAL_PART = 64;

export function isSendableAddress(address: string): boolean {
  if (address.length > MAX_ADDRESS) return false;
  if (/[\s\p{Cc},;<>()[\]\\"']/u.test(address)) return false;
  const parts = address.split('@');
  if (parts.length !== 2) return false;
  const [local = '', domain = ''] = parts;
  if (local === '' || local.length > MAX_LOCAL_PART) return false;
  return (
    domain.includes('.') &&
    !domain.startsWith('.') &&
    !domain.endsWith('.') &&
    !domain.includes('..')
  );
}

export interface KindContext {
  readonly workshop: Workshop;
  readonly site: Site;
  readonly payment: PaymentRow;
  readonly organisers: readonly EmailAddress[];
  readonly bookingNumber: number | undefined;
  readonly placesTaken: number;
}

export interface KindSpec {
  readonly idempotencyKey: (sessionId: string) => string;
  readonly maxAgeSeconds: number;
  readonly recipients: (context: KindContext) => readonly string[] | SkipReason;
  readonly render: (context: KindContext) => RenderedEmail | undefined;
}

export const KINDS: Readonly<Record<EmailKind, KindSpec>> = {
  confirmation: {
    idempotencyKey: (sessionId) => `confirmation:${sessionId}`,
    maxAgeSeconds: POLICY.maxAgeSeconds,
    recipients: ({ payment }) => {
      const address = payment.buyerEmail;
      if (address === null || address === '') return 'no-address';
      return isSendableAddress(address) ? [address] : 'invalid-address';
    },
    render: ({ workshop, site, payment }) =>
      renderConfirmation({ workshop, site, payment }),
  },
  'organiser-notice': {
    idempotencyKey: (sessionId) => `organiser-notice:${sessionId}`,
    maxAgeSeconds: POLICY.retryWindowSeconds,
    recipients: ({ organisers }) =>
      organisers.length === 0 ? 'no-recipients' : organisers,
    render: ({ workshop, payment, bookingNumber, placesTaken }) =>
      bookingNumber === undefined
        ? undefined
        : renderOrganiserNotice({
            workshop,
            payment,
            bookingNumber,
            placesTaken,
          }),
  },
};
