import { defaultFetch, postJson, type FetchLike } from './http';
import type { EmailMessage, EmailSender } from './ports';

const ENDPOINT = 'https://api.resend.com/emails';
const USER_AGENT = 'workshop-frontend';

export interface ResendOptions {
  readonly apiKey: string;
  readonly from: string;
  readonly replyTo: string | null;
  readonly fetch?: FetchLike;
}

export function createResendSender(options: ResendOptions): EmailSender {
  const fetchLike = options.fetch ?? defaultFetch;
  return {
    send: (message: EmailMessage) =>
      postJson(
        fetchLike,
        ENDPOINT,
        {
          authorization: `Bearer ${options.apiKey}`,
          'content-type': 'application/json',
          'user-agent': USER_AGENT,
          'idempotency-key': message.idempotencyKey,
        },
        {
          from: options.from,
          to: [message.to],
          subject: message.subject,
          html: message.html,
          text: message.text,
          ...(options.replyTo === null ? {} : { reply_to: [options.replyTo] }),
        },
        'id',
      ),
  };
}
