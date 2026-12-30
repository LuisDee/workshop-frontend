# The confirmation email and the organiser notice

A buyer's corrected address gets one more confirmation (task 6.42, `corrected-email.md`).

**Decision (owner, 2026-12-20).** Every paid booking gets one confirmation email with the workshop details. Stripe's own receipt stays on as the fallback. `PLAN.md` listed a custom email as out of scope. The owner moved it in scope as task 6.20.

## The idiom

An idempotent consumer in front of a transactional outbox. Delivery is at least once into a sink that drops repeats: the outbox has a unique key per checkout session and kind, and the provider drops a repeated `Idempotency-Key`.

Read 2026-12-20:

- Resend send API and idempotency: https://resend.com/docs/api-reference/emails/send-email. The key is 1 to 256 characters, kept 24 hours. The same key with another body answers 409 `invalid_idempotent_request`. A request in flight answers 409 `concurrent_idempotent_requests`, which is safe to retry.
- Resend errors: https://resend.com/docs/api-reference/errors. 429, 500 and 503 are retryable. A daily or monthly quota 429 is not worth a quick retry. 400, 401, 403, 404, 422 and the other 409 are permanent.
- Resend before a domain is verified: `onboarding@resend.dev` sends to the address of the Resend account itself and to `delivered@resend.dev`. The overseer checked both live on 2026-12-20. No other recipient is accepted.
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

`skipped` carries a reason: `refunded`, `disputed`, `no-address`, `invalid-address`, `other-product`, `too-old`, `email-corrected` (the first confirmation, before a try or a retry, gives way to the corrected address), `superseded` (a newer edit replaced a corrected address), `key-expired` (a correction back to the checkout address that could repeat the first confirmation after Resend forgot its key). The refund and dispute decision reads the payment ledger at send time with `ledgerView`, so a refund that lands before the first attempt, or between two attempts, stops the email. A part refund still gets one.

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

## Why fixtures never go to the real provider

The overseer sent a message to an `example.com` recipient through the real Resend API and Resend answered 422. So a test that needs a recipient uses `ana@example.com` and a catcher, never Resend. The Resend adapter is tested against a stubbed `fetch` (`tests/unit/email-resend.test.ts`) and the only real sends are the two by hand in "After the merge".

## How the catcher test runs

`npm run test:email` runs `tests/email/catcher.test.ts` with `vitest.email.config.ts`. The unit config does not include `tests/email/`, because this test needs a program that `npm run test:unit` must not need.

The nightly flake check repeats the same file 20 times with the same config (`vitestConfigArgs` in `scripts/lib/flake.mjs`), and its job installs Mailpit (`scripts/gates/70-flake.mjs`).

The test starts Mailpit itself (`scripts/lib/mailpit.mjs`): it finds the binary on `PATH` or in `MAILPIT_BIN`, picks free loopback ports at run time, waits for `GET /readyz`, and stops it in `afterAll`. It then opens a Miniflare D1 with the real migrations, builds the real webhook handler with the real email runtime in `catcher` mode (`tests/email/support/stack.ts`, the same wiring as `src/pages/api/stripe/webhook.ts` without the Cloudflare imports), and sends Stripe-signed `checkout.session.completed` fixtures to it, awaiting the `waitUntil` work. Then it reads the inbox over Mailpit's REST API.

What it proves: one message with the buyer as the only recipient, the right subject, From and reply-to, an HTML part and a text part, and the title, venue, address line, amount and date in Los Angeles equal to the content file. The same event again and a second, different event for the same payment leave one message. A buyer name or Instagram handle with HTML, a line break plus `Bcc:`, 5000 characters or right-to-left text arrives as text, and the real MIME has one `To` and no `Bcc` header. The message links only to the addresses in `site.json`, over https.

**html-check.** `GET /api/v1/message/{id}/html-check` answers `{ Warnings: [{ Slug, Title, Category, Results: [...] }], Platforms, Total: { Nodes, Tests, Supported, Partial, Unsupported } }`. The test requires `Tests` and `Nodes` above zero and `Total.Unsupported` (a percentage of the client checks) under 5. The message measured 0.8 with Mailpit 1.35.1 on 2026-12-20. The ceiling is a guard against a markup change that pulls in a feature many clients lack. It is a number we chose.

**link-check.** `GET /api/v1/message/{id}/link-check` answers `{ Errors, Links: [{ URL, StatusCode, Status }] }`. Mailpit fetches each link from its own process, so this step needs the internet. A hosted runner has it. The test sorts every row into one of four kinds.

| Kind | Rule | Effect |
| --- | --- | --- |
| broken | `StatusCode` 400 or more, except the next row. A 404, a 410, a 5xx, and 451 (Mailpit refusing a private address) | fails |
| walled | 401, 403, 429, 999. Social sites turn automated requests away this way | passes, says nothing about the link |
| unreachable | `StatusCode` 0, with the network error in `Status` ("no such host", a timeout) | fails when `CI` is set, after three tries two seconds apart. Warns on a laptop that is offline |
| ok | 2xx and 3xx. Redirects are not followed | passes |

So a network failure of an external host never reads as a 404, and it is never a quiet pass on CI. One test sends Mailpit a message with a link it refuses and a host that does not resolve, and checks that the first is `broken` and the second `unreachable`, so the classification is proven without the internet.

**Missing binary.** The test fails, on CI and on a laptop. The message says `brew install mailpit`. A skip would be a false green.

### Why a pinned binary and not a service container

The brief asked for Mailpit as a GitHub Actions service container. The gate matrix (`scripts/gates.mjs`, `ci.yml`) has no per-gate services, and every gate shares one job definition. Adding a service to that job would start Mailpit for every gate. A step that installs the pinned binary only for gates that ask for it (`setup: 'mailpit'`) follows the gitleaks step. It also makes the test own Mailpit's life, so the same test runs the same way on a laptop and in CI, with free ports and no fixed address.

The step in `.github/workflows/ci.yml` downloads `mailpit-linux-amd64.tar.gz` from the v1.35.1 release (`https://github.com/axllent/mailpit/releases/download/v1.35.1/mailpit-linux-amd64.tar.gz`), checks its SHA-256, extracts `mailpit` onto `PATH`, and only then runs. The release has no checksums file (`.../checksums.txt` answers 404). The hash `f4c0d62fcb32faa9747037990dc7667a255224055c9ed482511448fd85e94e20` is the `digest` the GitHub release API gives for that asset (`gh api repos/axllent/mailpit/releases/tags/v1.35.1`), and it equals the hash of a download made on 2026-12-20. A new Mailpit version means a new version and a new hash in that step.

The gate is `email-catcher` (`scripts/gates/62-email-catcher.mjs`, script `test:email`). It reads `src/email/`, `src/record/`, `src/scheduled.ts`, `src/lib/`, `src/content/`, `migrations/`, `tests/email/`, `tests/unit/support/` and `scripts/lib/mailpit.mjs`. `node scripts/gates.mjs why email-catcher` says why it runs.

## Try it on this Mac

`brew install mailpit`, then `npm run email:demo`. It needs no Stripe or Resend key. It starts Mailpit on loopback (ports 8025 and 1025 if free), records one made-up paid booking through the real webhook handler with an event signed by a secret made for that run, and prints the inbox address. It leaves Mailpit running until Ctrl-C. `npm run email:demo -- --once` prints the subject and exits. `node scripts/email-preview.mjs` writes the HTML and screenshots (phone and desktop, light and dark) to `docs/evidence/6.20/`.

## What the owner must supply

1. A Resend account.
2. An API key for the sandbox, stored as `RESEND_API_KEY` inside the JSON entry `resend/workshop/sandbox-email-settings` in the password store (see "How to switch it on"). Make a separate key for production when the time comes.
3. A sending domain verified in Resend, with SPF, DKIM and DMARC records. Without a verified domain Resend sends from `onboarding@resend.dev` to the Resend account's own address and to `delivered@resend.dev` only, so no real buyer would get a message. Production refuses an `@resend.dev` From.
4. The From address, on that domain (for example `bookings@<the domain>`). No reply-to address: the owner decided on 2026-12-21 that replies are not read, so `EMAIL_REPLY_TO` stays unset and the email tells buyers to message Steph or Deja on Instagram.

## How to switch it on

Four settings turn the email on. They are read once in `src/email/config.ts`. All four are declared as secrets in `cloudflare.config.ts`, so `EMAIL_MODE` and `EMAIL_FROM` are secrets too, not plain variables.

| Name | Value |
| --- | --- |
| `EMAIL_MODE` | `resend`. Absent, empty or `off` leaves everything as before. |
| `EMAIL_FROM` | One plain address, such as `bookings@<the domain>`. No name part. |
| `RESEND_API_KEY` | The key, `re_...`. |
| `ORGANISER_EMAILS` | See the organiser notice below. |

Replies are not read (owner decision 2026-12-21), so there is no `EMAIL_REPLY_TO` setting to supply. `MAILPIT_URL` and `EMAIL_MODE=catcher` are for a laptop only and are not declared on the Worker. The catcher is refused when `APP_ENV` is `production`.

Sandbox: the pass entry `resend/workshop/sandbox-email-settings` holds a JSON object of strings with the four keys `EMAIL_MODE`, `EMAIL_FROM`, `RESEND_API_KEY` and `ORGANISER_EMAILS`, the same shape as the door list entry. `npm run preview:deploy` reads it by default and puts the values in the secrets file it hands to `cf previews deploy`. If the entry is missing, the deploy still works, email stays off, and the deploy prints one notice line. The secrets file then carries `EMAIL_MODE=off` explicitly, because `cf` keeps secrets a preview already had when the new file leaves them out. A key outside the shared list in `scripts/lib/preview-settings.mjs` is refused by name. That list is shared by every entry, so any entry may carry the four email names, the three door list names and `STRIPE_WEBHOOK_SECRET`.

Production: `cf workers secrets update <NAME> --text` puts the value in the process list, so do not use it for the key. `npx cf cli search` finds `cf workers secrets bulk-edit`, which takes all four in one request body read from a file, and the dashboard works too. Not run here. `APP_ENV` must be set as the record already needs it.

Unproven: cf's own type text calls a `bindings.secret()` "a secret that the Worker requires". Whether a deploy with no value for one is refused was not tested, because nothing was deployed.

2026-12-21: the four names are declared in `cloudflare.config.ts`, and a preview takes them from the pass entry, and with no entry the secrets file sets `EMAIL_MODE=off` so a mode left on an earlier deploy cannot survive.

A wrong value does not break the webhook. The mode comes up `refused`, nothing is sent, the Worker logs `email-config-invalid` with the reason, and `/api/record/status` still counts what waits.

After the merge, once a key exists, the overseer does two real sends by hand: one to `delivered@resend.dev`, one to the owner's own inbox.

## The migration the overseer must apply

`migrations/0004_email_outbox.sql` goes to the sandbox and to production, the way `0003` did (`payment-record.md`, "Two databases"). `npx cf d1 migrations apply` takes the id and applies every migration not yet applied, so run it twice from the repository root:

- `npx cf d1 migrations apply 70ef8875-8128-41b0-a629-c0753504120a` (production, `workshop-payments`)
- `npx cf d1 migrations apply b7d94b57-f117-4ea5-87d1-f583d55077f3` (sandbox, `workshop-payments-sandbox`)

I have not run either. They change hosted databases.

**Deploy order.** A deploy of this code before the migration is safe. With `EMAIL_MODE` off the code reads and writes no email table, and the trigger that writes the intent only exists once the migration has run. Do not switch the mode on before the migration: the drain would fail to read `email_outbox`, log it, and send nothing.

**Payments that already exist.** The migration inserts one `email_outbox` row for every session that already has a `payment` row, dated from its first stored event. Nothing is sent at that point, because the mode is off. When the owner switches the mode on, each of those intents is due. A payment older than 48 hours gets a `skipped` row with reason `too-old`, so it is explained and not emailed. A payment from the last 48 hours is emailed, even though Stripe's receipt already went to that buyer. If the owner does not want that, switch the mode on only after those payments are older than 48 hours. One run starts at most 25 intents (`DRAIN_BATCH`). The production cron takes the rest a minute later. The sandbox has no cron, so a large backlog there waits for the next webhook or a manual run.

## Gaps this decision leaves open

- The catcher keeps no idempotency key, so a stale-claim takeover can show a message twice in Mailpit. The real provider drops it. No test depends on this.
- `link-check` depends on `instagram.com` answering. Instagram turning automated requests away is classed as walled and passes.
- The `html-check` ceiling of 5 percent is ours. It was measured once.

## The organiser notice (task 6.23)

**Decision (owner, 2026-12-20).** "The site sends Steph and Deja a short note on each sale: Booking 12 of 55, with the name and Instagram handle." It is a second kind of email on the same outbox, claim, log, sender port and renderer, not a second system.

### What is per kind

One table in `src/email/kinds.ts` holds, for each kind: the idempotency key (`confirmation:<session id>`, `organiser-notice:<session id>`), who receives it, and the render function. The drain reads the table and does not branch on kind. A confirmation has one recipient, the buyer. A notice goes to the whole organiser list in one provider request.

| | Confirmation | Organiser notice |
| --- | --- | --- |
| Recipients | the buyer's address | `ORGANISER_EMAILS` |
| Age limit before the first attempt | 48 hours | 48 hours, the same. A booking the reconciliation catches after a long webhook outage is still noticed. Old bookings are not noticed, because 0005 marks each `before-notice` and an empty list gives `no-recipients` until the owner sets it |
| Skip reasons | `refunded`, `disputed`, `other-product`, `too-old`, `no-address`, `invalid-address` | `refunded`, `disputed`, `other-product`, `too-old`, `no-recipients`, `before-notice` |

Each kind has its own claim and its own log rows, keyed `(session_id, kind, seq)`. A notice that fails, retries or crashes does not delay or fail the confirmation, and the reverse, because the drain already isolates each intent. One run takes at most 25 intents of each kind (`DRAIN_BATCH`), so a pile of notices cannot starve confirmations.

### The number, and how it reads after a refund

`bookingNumber` (`src/record/derive.ts`) is the 1-based place of a session among the in-scope paid sessions, ordered by when the first payment row of each was stored (`storedAt`), then `compareRows`, so a payment that arrives late takes the next number and a number already sent is never reused. A refund does not change anyone's number, so a retry or a late send gives the same N. `placesTaken` is the count `npm run attendees` prints as `Places:`, and the notice's second line uses it. After bookings 1, 2 and 3, a refund of booking 2 and a new booking, that booking reads "Booking 4 of 55" and "3 places taken now" (1, 3 and 4). A notice for a refunded booking is not sent (`refunded`). A refund sends no notice in this task.

### The recipients

`ORGANISER_EMAILS` is a Worker secret, set outside the repository, as `EMAIL_FROM` is: comma-separated plain addresses, parsed once in `src/email/config.ts` with the same address rule as `EMAIL_FROM`. Each entry is trimmed, empty entries (a trailing comma) are ignored, duplicates are dropped case-insensitively, and more than 10 addresses is refused. One bad entry makes the whole list unusable, never the whole email config: confirmations keep going, the notice is skipped with `no-recipients`, and the Worker logs `email-config-invalid` naming the entry number and never its value. Unset or empty means no notice, and is not a problem. `EMAIL_MODE=off` still means no email of any kind. An address never reaches a log line, an error report or the status answer.

### What the notice holds

Subject `Booking N of C: <title>` with C from `capacity` in the content file. No buyer text and no line break in the subject. Body: the headline, "P places taken now", then Name, Instagram (or "not given"), Ticket (`Early bird` for the early-bird price, `Standard` for the price, otherwise `Other price`), Paid, and Paid at in Los Angeles time with the zone. No buyer address anywhere, no link, no image. The name and handle are escaped, cleaned of control and bidi characters, and cut at 80 characters, as in the confirmation.

### Migration 0005

SQLite cannot widen a CHECK in place, so `migrations/0005_email_organiser_notice.sql` does the 12-step rebuild of both tables: drop the intent trigger first, create the new tables with `kind IN ('confirmation', 'organiser-notice')`, copy every row with its id, drop the old tables, rename the new ones, recreate all six append-only triggers, then backfill. Every existing paid session gets a notice intent and a `skipped` log row with reason `before-notice`, so old bookings are explained and never noticed later. Last, the intent trigger is recreated so one payment row writes both intents in the same statement. The test applies 0005 on a database holding 0004 rows and loses none.

**The overseer applies 0005 to the sandbox database first, notes the D1 Time Travel bookmark, then runs it on production.** The same two commands as 0004, `npx cf d1 migrations apply <id>`. Not run here. **Deploy this code first, then apply 0005.** The new code reads confirmation rows as before, so it is safe on the 0004 tables with the mode on. The order that breaks is 0005 applied while the old code is still live with `EMAIL_MODE` on: the old drain (kind literal `'confirmation'` in `store.ts`) throws on the first notice row and sends no confirmation. If 0005 must go first, switch `EMAIL_MODE` off for the gap.

### How to switch it on

| Name | Kind | Value |
| --- | --- | --- |
| `ORGANISER_EMAILS` | secret | `steph@<domain>,deja@<domain>`. Up to 10 plain addresses. Absent or empty means no notice. |

### Try it

`npm run email:demo` shows both mails, the confirmation to the buyer and the notice to two made-up organisers. `npm run test:email` proves one of each per payment and no more on a replay. `node scripts/email-preview.mjs organiser-notice` writes the screenshots to `docs/evidence/6.23/`.
