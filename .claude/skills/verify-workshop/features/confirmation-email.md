---
summary: Covers the confirmation email every paid booking gets (task 6.20), off by default, sent through Resend or a local Mailpit, with the facts from the content file and the buyer's typing shown as text.
---

# Confirmation email

A buyer who pays gets one email with the workshop details. The webhook stores the payment, a trigger writes the intent to email in the same statement, and a drain claims it and sends it. An organizer who edits the customer's email in the Stripe Dashboard gets the same message sent to the new address once. `EMAIL_MODE` picks the sender: `off` (the default, nothing changes), `resend` or `catcher` (Mailpit, loopback only, refused in production). Code: `src/email/`, `migrations/0004_email_outbox.sql`, `migrations/0006_email_corrections.sql`, `src/scheduled.ts`. Decision: `docs/decisions/email.md`.

## Sub-features

- `email-one-per-payment` the same event twice, two events for one payment, the webhook and the reconciliation both seeing it, two racing drains and a stale claim each end in one email.
- `email-message` subject `You're in! <title>`, in Steph's design (task 6.30): an HTML part and a hand-written text part with the first name (`Hi there!` when there is none), title, date as `Saturday, January 23rd, 2027`, time and zone, venue and city, address, amount paid, an Apple Maps link built from the address (left out while the address is to be confirmed), what to bring, before you arrive, and a footer that says replies are not read and links Steph and Deja on Instagram from `site.json`. No email address, no reply-to, no images. One remote request: her Google Fonts stylesheet link.
- `email-hostile-input` a buyer name with HTML, a line break plus `Bcc:`, 5000 characters or right-to-left text arrives as text, and only the first word of the name is used. Cut at 80 characters, one `To`, no `Bcc`.
- `email-skips` a refund, a dispute, another product, no address, a bad address or a payment older than 48 hours sends nothing and logs why.
- `email-retry` five attempts, backoff 1, 5, 15 and 60 minutes, the first attempt in `waitUntil`, the cron for the rest.
- `email-status` `/api/record/status` shows counts only, never an address.
- `email-corrected` a `customer.updated` event whose email changed sends one `corrected-confirmation` to each distinct new address of each booking, under repeats, racing drains, and the webhook and the poll together. The newest edit wins in any arrival order. A phone or name edit, a change of letter case and a return to the address already used send nothing. A first confirmation not yet tried stands down (`email-corrected`) so the wrong address gets nothing. Refunded, disputed, other product, an unknown customer and an edit older than 48 hours send nothing. A cleared or unsendable address is skipped with a reason.
- `email-sent-by-hand` a booking already sent by hand takes one row in `correction_log` (`event` `skipped`, `reason` `sent-by-hand`, the address lower-cased) before the edit in Stripe, and the later edit sends nothing.

## How to get to it (user POV)

- A visitor pays through the Stripe link and the email arrives at the address they gave Stripe. With the mode off there is no email, only Stripe's own receipt.
- A buyer who mistyped it asks an organizer, who changes the email on the customer's page in the Stripe Dashboard. The email arrives at the new address. The webhook brings the edit at once where the endpoint sends `customer.updated`. Otherwise the reconciliation brings it within 30 minutes and the next minute's drain sends it.
- On a Mac with `brew install mailpit`: `npm run email:demo` records a made-up booking and prints the inbox address, `http://127.0.0.1:8025`. Open it to read the message.

## Driving it offline

- **Journey.** `npm run email:demo -- --once`, then `npm run test:email`. The first runs the real webhook handler, a Miniflare D1 with the real migrations and the catcher adapter against a real Mailpit, with an event signed by a secret made for the run. The second sends signed events and reads the inbox over Mailpit's REST API, with `html-check` and `link-check`. Run on 2026-12-20.
- **Correction.** `npx vitest run tests/unit/email-correction.test.ts tests/unit/record-email-change.test.ts`, then `npm run test:email`, which edits a paid customer's email and reads both messages from Mailpit. Run on 2026-12-29: both exit 0. A send through Resend and a real Dashboard edit are not driven.
- **Screenshots.** `node scripts/email-preview.mjs` renders the real message (Steph's design, 6.30) at the `iPhone 17` width and at desktop width, light and dark, into `docs/evidence/6.20/`, with computed contrast and overflow checks.
- Task 6.30 (Steph's design): the unit tests and snapshots cover the new message; `npm run test:email` and the screenshots were not rerun on that branch (no Mailpit or browser suites there), so hosted checks and the overseer's test send are the proof.
- Not driven: a send through Resend. Nothing in the repository holds a key. The overseer sends once to `delivered@resend.dev` and once to the owner's inbox after the merge.

## Gotchas

- A missing `mailpit` binary fails the test and the demo with the install command. It is never skipped.
- `link-check` needs the internet: Mailpit fetches `instagram.com` itself. Offline, the test warns. With `CI` set it fails.
- The webhook route cannot be imported by vitest (it needs `cloudflare:workers`), so the test builds the same wiring from `src/record/webhook.ts` and `src/email/runtime.ts` in `tests/email/support/stack.ts`.
