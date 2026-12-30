import type { Site, Workshop } from '../lib/content-schema';
import type { PaymentRow } from '../record/row';
import { isTestBooking } from '../record/derive';
import type { EmailAddress } from './config';
import { type EmailKind, type SkipReason } from './ports';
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

async function fingerprint(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 32);
}

export interface KindSpec {
  readonly idempotencyKey: (
    sessionId: string,
    to: readonly string[],
  ) => string | Promise<string>;
  readonly recipients: (context: KindContext) => readonly string[] | SkipReason;
  readonly render: (context: KindContext) => RenderedEmail | undefined;
}

export const KINDS: Readonly<Record<EmailKind, KindSpec>> = {
  confirmation: {
    idempotencyKey: (sessionId) => `confirmation:${sessionId}`,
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
    recipients: ({ organisers }) =>
      organisers.length === 0 ? 'no-recipients' : organisers,
    render: ({ workshop, payment, bookingNumber, placesTaken }) =>
      bookingNumber === undefined && !isTestBooking(payment)
        ? undefined
        : renderOrganiserNotice({
            workshop,
            payment,
            bookingNumber,
            placesTaken,
          }),
  },
  // The same message as the confirmation, under a key of its own for each address.
  'corrected-confirmation': {
    idempotencyKey: async (sessionId, to) =>
      `corrected-confirmation:${sessionId}:${await fingerprint(to.join(','))}`,
    recipients: (context) => KINDS.confirmation.recipients(context),
    render: (context) => KINDS.confirmation.render(context),
  },
};
