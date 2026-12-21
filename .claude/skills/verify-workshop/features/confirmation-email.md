---
summary: Covers the confirmation email every paid booking gets (task 6.20), off by default, sent through Resend or a local Mailpit, with the facts from the content file and the buyer's typing shown as text.
---

# Confirmation email

A buyer who pays gets one email with the workshop details. The webhook stores the payment, a trigger writes the intent to email in the same statement, and a drain claims it and sends it. `EMAIL_MODE` picks the sender: `off` (the default, nothing changes), `resend` or `catcher` (Mailpit, loopback only, refused in production). Code: `src/email/`, `migrations/0004_email_outbox.sql`, `src/scheduled.ts`. Decision: `docs/decisions/email.md`.

## Sub-features

- `email-one-per-payment` the same event twice, two events for one payment, the webhook and the reconciliation both seeing it, two racing drains and a stale claim each end in one email.
- `email-message` subject `Booking confirmed: <title>`, an HTML part and a text part with title, date and time in Los Angeles, venue name, the street address line (`135 N Victory Blvd, Burbank, CA 91502`), amount paid and the Instagram contacts from `site.json`, led by one line: replies to this email are not read, and questions go to Steph or Deja on Instagram (the names and links from `site.json`). No reply-to, no email address, no remote images.
- `email-hostile-input` a buyer name or Instagram handle with HTML, a line break plus `Bcc:`, 5000 characters or right-to-left text arrives as text. Cut at 80 characters, one `To`, no `Bcc`.
- `email-skips` a refund, a dispute, another product, no address, a bad address or a payment older than 48 hours sends nothing and logs why.
- `email-retry` five attempts, backoff 1, 5, 15 and 60 minutes, the first attempt in `waitUntil`, the cron for the rest.
- `email-status` `/api/record/status` shows counts only, never an address.

## How to get to it (user POV)

- A visitor pays through the Stripe link and the email arrives at the address they gave Stripe. With the mode off there is no email, only Stripe's own receipt.
- On a Mac with `brew install mailpit`: `npm run email:demo` records a made-up booking and prints the inbox address, `http://127.0.0.1:8025`. Open it to read the message.

## Driving it offline

- **Journey.** `npm run email:demo -- --once`, then `npm run test:email`. The first runs the real webhook handler, a Miniflare D1 with the real migrations and the catcher adapter against a real Mailpit, with an event signed by a secret made for the run. The second sends signed events and reads the inbox over Mailpit's REST API, with `html-check` and `link-check`. Run on 2026-12-20.
- **Screenshots.** `node scripts/email-preview.mjs` renders the real message at the `iPhone 17` width and at desktop width, light and dark, into `docs/evidence/6.20/`, with computed contrast and overflow checks.
- Not driven: a send through Resend. Nothing in the repository holds a key. The overseer sends once to `delivered@resend.dev` and once to the owner's inbox after the merge.

## Gotchas

- A missing `mailpit` binary fails the test and the demo with the install command. It is never skipped.
- `link-check` needs the internet: Mailpit fetches `instagram.com` itself. Offline, the test warns. With `CI` set it fails.
- The webhook route cannot be imported by vitest (it needs `cloudflare:workers`), so the test builds the same wiring from `src/record/webhook.ts` and `src/email/runtime.ts` in `tests/email/support/stack.ts`.
