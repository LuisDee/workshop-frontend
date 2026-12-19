---
summary: Covers the Stripe webhook and the append-only payment record, driven offline with SDK-signed payloads against a real D1 in Miniflare.
---

# Payment record

`POST /api/stripe/webhook` is the only writer of the payment record. Its handler is `src/record/webhook.ts`, the tables are `migrations/0001_payment_events.sql` and `0002_payment_scope.sql`, and "who is coming" is `attendees()` in `src/record/derive.ts`. A visitor sees none of it. The proof is what Stripe can observe: the status code it gets back, and what a later read of the rows says.

## Sub-features

- `record-signature` a body altered after signing, a wrong secret, a timestamp older than 300 s, no header, an empty header and a header with extra spaces each answer 400 and store nothing.
- `record-store` a paid checkout answers 200 and one row. A repeat delivery, a twin event (new event id, same session and type) and ten identical concurrent deliveries leave one row.
- `record-retry` a failing store answers 500 and the retry stores the row. A handled event the code cannot read answers 500. A missing signing secret answers 500.
- `record-states` a paid then partly refunded then fully refunded payment, a refund that arrives before its payment, a failed refund, and a dispute after a refund each read back as the right state.
- `record-append-only` UPDATE, DELETE and every REPLACE form are refused by the database, and the old row survives.
- `record-scope` a lesson, a dashboard invoice and a saved card are stored and none counts as a place. A checkout from the workshop link, or with its label, does.
- `record-endpoint` `npm run stripe:endpoint` creates, repairs and deduplicates the one webhook endpoint, refuses on a machine with no readable password store, and names the missing key permission. `npm run stripe:sync` and `stripe:verify` make no endpoint call.

## How to get to it (user POV)

- A buyer pays on Stripe's page. Stripe then calls the webhook. Nothing on the site changes. The owner reads the rows (task 6.17b adds `npm run attendees`).

## Driving it offline

Preconditions:

- Nothing to start. The tests start a real D1 inside Miniflare and make global `fetch` throw, so a pass proves the network was not needed.

- **Journey.** `npx vitest run tests/unit/record-webhook.test.ts tests/unit/record-ledger.test.ts tests/unit/record-derive.test.ts tests/unit/record-classify.test.ts tests/unit/record-append-only.test.ts tests/unit/record-scope.test.ts`. Each test signs a payload with the Stripe SDK (`generateTestHeaderStringAsync`), sends it to the real handler, and reads the rows back from D1.
- **Seeded faults.** `node scripts/check-the-checks.mjs --group=commands "payment record:"` prints `PASS` for each of the sixteen faults named `payment record: ...`.

Evidence: run on 2026-12-19 (task 6.17a), exit 0. A sandbox run against the real Stripe is 6.17b and needs the key permissions listed in `docs/decisions/payment-record.md`.

## Gotchas

- Miniflare's D1 `exec` runs one line per statement, so the tests split the migration file themselves (`statementsOf` in `tests/unit/support/record.ts`) and run each statement with `prepare().run()`.
- `INSERT OR REPLACE` deletes a colliding row without firing the delete trigger, because SQLite runs delete triggers for REPLACE only when `recursive_triggers` is on. The `BEFORE INSERT` trigger in the migration closes that hole. The writer inserts nothing for a repeat, so it never reaches the trigger.
- The webhook route reads `STRIPE_WEBHOOK_SECRET` and the `DB` binding. Without them it answers 500, never 200.
