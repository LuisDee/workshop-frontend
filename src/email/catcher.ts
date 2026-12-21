import { defaultFetch, postJson, type FetchLike } from './http';
import type { EmailMessage, EmailSender } from './ports';

export interface CatcherOptions {
  readonly url: URL;
  readonly from: string;
  readonly replyTo: string | null;
  readonly fetch?: FetchLike;
}

/** Mailpit has no idempotency key. */
export function createCatcherSender(options: CatcherOptions): EmailSender {
  const fetchLike = options.fetch ?? defaultFetch;
  const endpoint = new URL('/api/v1/send', options.url).href;
  return {
    send: (message: EmailMessage) =>
      postJson(
        fetchLike,
        endpoint,
        { 'content-type': 'application/json' },
        {
          From: { Email: options.from },
          To: message.to.map((Email) => ({ Email })),
          Subject: message.subject,
          HTML: message.html,
          Text: message.text,
          ...(options.replyTo === null
            ? {}
            : { ReplyTo: [{ Email: options.replyTo }] }),
        },
        'ID',
      ),
  };
}
