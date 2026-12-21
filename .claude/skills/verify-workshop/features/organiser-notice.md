---
summary: Covers the booking notice the organisers get for each paid booking (task 6.23): Booking N of C, the buyer's name and handle, never the buyer's address, on the same outbox as the confirmation.
---

# Organiser notice

Each paid booking sends the organisers one short email, "Booking 12 of 55". It is a second kind on the confirmation's outbox: the same trigger writes both intents, the same claim and log, the same sender. The recipients are the Worker value `ORGANISER_EMAILS`, set by the owner outside the repository. Code: `src/email/kinds.ts`, `src/email/render.ts`, `migrations/0005_email_organiser_notice.sql`. Decision: `docs/decisions/email.md`.

## Sub-features

- `notice-one-per-payment` a repeated event, the webhook plus the reconciliation and repeated drains give one notice, with the key `organiser-notice:<session id>`, to the whole list in one request.
- `notice-message` subject `Booking N of C: <title>`, C from the content file. Body: places taken now (same count as `npm run attendees`), name, Instagram or "not given", ticket, paid, paid at in Los Angeles. No buyer address, no image, no link.
- `notice-hostile-input` a name or handle with HTML, `Bcc:` after a line break, bidi controls or 5000 characters is escaped and cut. The subject carries none of it.
- `notice-independence` a failing or retrying notice never delays or fails the confirmation, and the reverse. Never to the buyer, and the confirmation never to the organisers.
- `notice-skips` no recipients, a booking from before 0005, a payment older than 48 hours, a refund, a dispute and another product each write a final `skipped` row and send nothing.

## How to get to it (user POV)

- A visitor pays through the Stripe link. The organisers read the notice at the addresses in `ORGANISER_EMAILS`. With the mode off, or no list, nothing is sent.
- On a Mac with `brew install mailpit`: `npm run email:demo` records a made-up booking and prints both mails: the confirmation to the buyer and the notice to two made-up organisers.

## Driving it offline

- **Journey.** `npm run email:demo -- --once`, then `npm run test:email`. Run on 2026-12-20.
- **Screenshots.** `node scripts/email-preview.mjs organiser-notice` renders the real message at the `iPhone 17` width and at desktop width, light and dark, into `docs/evidence/6.23/`.
- Not driven: a send through Resend. Nothing in the repository holds a key.

## Gotchas

- A refund sends no notice in this task.
- Bookings that existed when 0005 ran get a `before-notice` skip and are never noticed later.
- One bad entry in `ORGANISER_EMAILS` empties the list and logs the entry number. Confirmations keep going.
