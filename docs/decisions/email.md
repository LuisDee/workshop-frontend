# The confirmation email

**Decision (owner, 2026-12-20).** Every paid booking gets one confirmation email with the workshop details. Stripe's own receipt stays on as the fallback. `PLAN.md` listed a custom email as out of scope. The owner moved it in scope as task 6.20.

## The idiom

An idempotent consumer in front of a transactional outbox. Delivery is at least once into a sink that drops repeats: the outbox has a unique key per checkout session and kind, and the provider drops a repeated `Idempotency-Key`.

Read 2026-12-20:

- Resend send API and idempotency: https://resend.com/docs/api-reference/emails/send-email. The key is 1 to 256 characters, kept 24 hours. The same key with another body answers 409 `invalid_idempotent_request`. A request in flight answers 409 `concurrent_idempotent_requests`, which is safe to retry.
- Resend errors: https://resend.com/docs/api-reference/errors. 429, 500 and 503 are retryable. A daily or monthly quota 429 is not worth a quick retry. 400, 401, 403, 404, 422 and the other 409 are permanent.
- Resend before a domain is verified: `onboarding@resend.dev` sends only to the address of the Resend account itself.
- Mailpit v1.35.1 (2026-12-13): https://github.com/axllent/mailpit. `POST /api/v1/send` over plain HTTP, `GET /api/v1/messages`, `GET /api/v1/message/{id}` (`latest` works), `.../html-check`, `.../link-check`, `DELETE /api/v1/messages`, `GET /readyz`.
- Stripe: dedupe on the event id and on object id plus event type, answer 2xx fast, do the work after. https://docs.stripe.com/webhooks.

## Choices

| Question | Choice | Rejected, and why |
| --- | --- | --- |
| Sender | Resend through `fetch`, behind the `EmailSender` port | Cloudflare Email Service: public beta, no idempotency key. Postmark: no idempotency key. SES: heavy for a Worker. |
| Catcher | Mailpit, over its HTTP API | MailHog: no release since 2020. |
| HTML | Hand-written table HTML | react-email and mjml: a build step and a React dependency for one message. |
| Outbox | About 150 lines of our own on D1 | No D1 outbox library exists. |

## Where the intent is written

A trigger on `payment_events` inserts the outbox row when a `payment` row lands. The row is created in the same statement as the payment, so a payment cannot exist without it, whichever path wrote it: the webhook, the scheduled reconciliation or a later route. The unique key `(session_id, kind)` makes two events for one payment, a replayed event and the reconciliation seeing a payment the webhook already stored all end in one intent.

`payment_events` gets no `sent` column. Rule 14 stands.

## The outbox is two insert-only tables

- `email_outbox`: one row per checkout session and kind. The intent.
- `email_log`: one row per step. `claimed`, then one of `sent`, `retry`, `failed`, `skipped`. `seq` counts from 1 per session and kind, and `(session_id, kind, seq)` is unique.

State is a fold over the log rows, as the attendee list is a fold over the payment rows.

| State | The latest row is |
| --- | --- |
| due | no row, or `retry` whose backoff has passed |
| waiting | `retry` whose backoff has not passed |
| in flight | `claimed` newer than the lease |
| stale claim, due | `claimed` older than the lease |
| sent, failed, skipped | that event. Final. |

A runner claims by inserting the next `seq`. If another runner took that `seq`, the insert reports `taken` and the runner sends nothing. A crash after the claim leaves a claim that goes stale after the lease, and the next run takes over with the same `Idempotency-Key`. Resend then answers with the first message, so a send that the provider accepted but the Worker never recorded does not become a second email.

The catcher keeps no idempotency key. A stale takeover can show twice in a catcher. That is acceptable for a local tool and the tests do not depend on it.

## Retry numbers

| Number | Value | Why |
| --- | --- | --- |
| Attempts | 5 | A provider outage that outlasts 80 minutes is for a person to see, not a loop. |
| Backoff after failure 1, 2, 3, 4 | 1, 5, 15, 60 minutes | The first retry catches a blip. The last leaves room for a short outage. |
| Lease | 5 minutes | Longer than the 10 second send timeout, shorter than the first backoff steps that matter. |
| Retry window | 6 hours after the first claim | Under the 24 hour life of a Resend idempotency key. No retry starts after it. |
| Age limit | 48 hours from the payment, checked before the first claim | A late reconciliation still gets an email. Nobody wants one a week late. The reason `too-old` is written. |
| Send timeout | 10 seconds | A timeout counts as retryable and is written as `retry` with reason `timeout`. |

A permanent provider answer (400, 401, 403, 404, 422, the invalid-idempotency 409) writes `failed` at once. Quota 429s count as retryable.

## Who gets nothing, and the record of why

`skipped` carries a reason: `refunded`, `disputed`, `no-address`, `invalid-address`, `other-product`, `too-old`. The refund and dispute decision reads the payment ledger at send time with `ledgerView`, so a refund that lands before the first attempt, or between two attempts, stops the email. A part refund still gets one.

`other-product` means the payment row does not carry this workshop's label or is not in payment mode. The brief says a lesson bought on the same account must not get a workshop email. The check uses the label only, because the drain holds no Stripe key and cannot read the link ids.

## When the first attempt runs

The webhook stores the event, answers 200, and starts the first attempt with `waitUntil`. A failure there never changes the answer to Stripe. The production per-minute cron runs the same drain for everything due. The sandbox is a Cloudflare preview with no cron (task 6.19b), so in the sandbox a retry waits for the next webhook that calls the drain, or for a manual run.

## The port

`EmailSender` has three adapters, as `src/stripe/real.ts` and `fake.ts` do.

| Adapter | File | Used by |
| --- | --- | --- |
| Resend | `src/email/resend.ts` | production and the sandbox |
| In-memory fake | `tests/unit/support/email.ts` | unit tests |
| Catcher (Mailpit HTTP) | `src/email/catcher.ts` | local runs and CI |

One variable, `EMAIL_MODE`, picks the adapter: `off` (the default), `resend`, `catcher`. It is parsed once in `src/email/config.ts`. With `off` the webhook and the cron behave as before and no email code runs. The outbox rows are still written, because the trigger does not know the mode. When the owner switches the mode on, payments from the last 48 hours get their email and older ones are marked `too-old`.

`catcher` is refused unless its address is loopback, and refused whenever `APP_ENV` is `production`. `resend` with a missing key, a key that is not shaped like a Resend key, or a missing From address refuses to send and logs `email-config-invalid` with the reason. In production the From address must not end in `@resend.dev`.

## What the message holds

Built from the content file, the site file and the payment row only. Buyer name, workshop title, date and time in Los Angeles with the zone named, venue name and address line as the content file says it, what was paid, and how to reach Steph and Deja with the contact the site shows. No policy claims, no promotion. An HTML part and a plain text part. No remote images.

The buyer types the name and the Instagram handle at checkout. They render as text: HTML is escaped, line breaks become spaces, a value is cut at 80 characters, and right-to-left text sits in an isolated `dir="auto"` span. The subject holds no buyer text. The address is checked before it goes to a provider.

## Privacy

The repository is public. Fixtures use made-up names at `example.com`. Logs carry the checkout session id and never an address, a name or a key. The status route carries counts only.
