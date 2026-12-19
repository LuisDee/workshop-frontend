# The payment record

**Decision (owner, 2026-12-19).** Every payment is recorded by us, not only by Stripe. A Stripe webhook writes one row per event into an append-only D1 table. "Who is coming" is a fold over the rows, never a flag that gets flipped. This reverses the earlier "no database, no webhook" line in `PLAN.md`.

## The idiom

An idempotent consumer in front of an insert-only ledger. State is derived by reading rows in a fixed total order, so any arrival order and any repetition ends in the same answer.

- Stripe says to dedupe on the event id, and also on `data.object.id` plus the event type, because Stripe can send two Event objects for one thing. Read 2026-12-19: https://docs.stripe.com/events/manage-webhook-endpoints and https://docs.stripe.com/webhooks.
- Verify the signature on the raw body. `stripe` 23.3.0: `await stripe.webhooks.constructEventAsync(raw, header, secret, undefined, Stripe.createSubtleCryptoProvider(), receivedAt)`. The default tolerance of 300 s stays. A replay inside that window verifies, so the unique event id is the only replay guard.
- Fulfil on `checkout.session.completed` only when `payment_status` is not `unpaid`, and on `checkout.session.async_payment_succeeded` later. Read 2026-12-19: https://docs.stripe.com/checkout/fulfillment.
- D1 for a transactional record. KV is eventually consistent and wrong for it. https://developers.cloudflare.com/workers/platform/storage-options/ (2026-12-19).
- Hermetic D1: `@cloudflare/vitest-pool-workers` does not fit vitest 5.1.2, so the tests use Miniflare directly (`miniflare` is pinned to the version `@cloudflare/vite-plugin` already ships). Measured 2026-12-19: `ON CONFLICT DO NOTHING` reports `meta.changes` 0 on a repeat, a `RAISE(ABORT)` trigger stops UPDATE and DELETE, and `INSERT OR REPLACE` skips the delete trigger.

## Shape

| Piece | File |
| --- | --- |
| Handled events, one list for the handler and the Stripe endpoint | `src/record/events.ts` |
| Row, one type per kind | `src/record/row.ts` |
| Event to row, parsed with zod at the edge | `src/record/classify.ts` |
| Port and D1 adapter | `src/record/ledger.ts`, `src/record/d1-ledger.ts` |
| Who is coming | `src/record/derive.ts` |
| Handler and route | `src/record/webhook.ts`, `src/pages/api/stripe/webhook.ts` |
| Table and triggers | `migrations/0001_payment_events.sql` |
| The endpoint as desired state | `src/stripe/webhook-endpoint.ts` |

## What differs from the brief

- **`object_key`.** The brief's key is (object id, event type). `refund.updated` and `charge.dispute.updated` legitimately fire several times for one object with a new status, and that key would drop the second state without a sound. So `object_key` is the object id for a session, `id:status` for a refund or a dispute, and `id:amount_refunded` for `charge.refunded`. The same status twice still collapses. A separate `object_id` column keeps the plain id.
- **The writer is `INSERT ... SELECT ... WHERE NOT EXISTS`, not `ON CONFLICT DO NOTHING`.** A `BEFORE INSERT` trigger has to refuse any colliding insert, because `INSERT OR REPLACE` deletes the old row without running the delete trigger. A trigger cannot tell `DO NOTHING` from `REPLACE`, so the writer checks for the collision itself and inserts nothing for a repeat. The unique constraints stay as the backstop for two writers racing: the loser throws, the handler answers 500, and Stripe's retry lands as a duplicate.
- **Order of rows.** `compareRows` sorts by Stripe's event time, then a fixed rank of the event type, then the status text, then the event id. The status text keeps the latest state of one refund or dispute from depending on which twin's event id was stored first.
- **A refund counts when its latest status is not `failed` or `canceled`.** `charge.refunded` adds the charge's refunded total, and the larger of the two sums wins, so a missing `refund.*` event does not hide a refund.
- **A dispute counts as `disputed` until its latest status is `won` or `warning_closed`.**
- **An unreadable handled event answers 500.** It is retried and shows in Stripe's delivery log, and the record never drops it silently.

## The endpoint is desired state

`npm run stripe:sync` creates and repairs one webhook endpoint at `<site>/api/stripe/webhook`, tagged `managedBy=workshop-sync`, with exactly `HANDLED_EVENTS` and the API version in `src/stripe/real.ts`. Stripe cannot change an endpoint's API version, so a mismatch is an error that asks for a delete.

Stripe shows the signing secret once, when it creates the endpoint. The sync gives it to a `SecretSink`. The script's sink runs `pass insert --multiline --force stripe/workshop/sandbox-webhook-secret` and sends the secret on stdin. Live uses `stripe/workshop/live-webhook-secret` and only with `--live`. The secret is never an argument and never printed, and `scrubKeys` hides any `whsec_` value.

**A crash after the create and before the store.** The secret would be lost, so the endpoint is useless. The safest choice is to replace it: a managed endpoint whose secret the sink does not hold is deleted and created again in the next run, and the new secret is stored. A short gap in deliveries follows, which the reconciliation in 6.17b closes. The other choice, telling the owner to delete it by hand, breaks rule 3.

## What the owner must switch on

1. Create the D1 database `workshop-payments` and put its id in the Cloudflare config, then apply the migration: `npx cf d1 migrations apply <database>` from the repository root. The migration folder is `migrations/`, the default.
2. Give the sandbox restricted key these permissions, then run `npm run stripe:sync -- --apply`: webhook endpoints write, events read, checkout sessions read. The key lacks them today, and the sync stops with the permission it names.
3. Put the secret on the Worker. The sync prints the one command, and it reads the secret from `pass` without showing it: `pass show stripe/workshop/sandbox-webhook-secret | npx wrangler secret put STRIPE_WEBHOOK_SECRET`. Checked against the Cloudflare docs on 2026-12-19, not run. `cf workers secrets update` takes the value as `--text`, which would put it in the process list.
4. Task 6.16 adds an Instagram custom field with the key `instagram`. Until it ships, the Instagram column is empty.

## Privacy

For each payment we keep Stripe's ids, the amount, and the buyer's name, email and Instagram handle. `src/content/pages/privacy.json` says so.
