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
| Who is coming, and unmatched money | `src/record/derive.ts` |
| The one insert path, for the webhook and for reconciliation | `src/record/ingest.ts` |
| Handler and route | `src/record/webhook.ts`, `src/pages/api/stripe/webhook.ts` |
| Reconciliation: reader port, plan, run | `src/record/reconcile.ts`, `src/stripe/real-reader.ts` |
| Run log, status judge, status route | `migrations/0003_reconcile_runs.sql`, `src/record/run-log.ts`, `src/record/d1-run-log.ts`, `src/record/status.ts`, `src/record/status-handler.ts`, `src/pages/api/record/status.ts` |
| Scheduled entry the Worker calls | `src/record/scheduled.ts` (`runReconcileFromEnv`), the schedule in `src/record/cron.ts` |
| Table and triggers | `migrations/0001_payment_events.sql` |
| Mode and workshop label | `migrations/0002_payment_scope.sql` |
| The endpoint as desired state, plan and sync | `src/stripe/webhook-endpoint.ts` |
| The secret store (`pass`) | `src/stripe/pass-store.ts` |
| The `stripe:endpoint` command | `src/stripe/endpoint-cli.ts`, `scripts/stripe-endpoint.mjs` |

## What differs from the brief

- **`object_key`.** The brief's key is (object id, event type). `refund.updated` and `charge.dispute.updated` legitimately fire several times for one object with a new status, and that key would drop the second state without a sound. So `object_key` is the object id for a session, `id:status` for a refund or a dispute, and `id:amount_refunded` for `charge.refunded`. The same status twice still collapses. A separate `object_id` column keeps the plain id.
- **The writer is `INSERT ... SELECT ... WHERE NOT EXISTS`, not `ON CONFLICT DO NOTHING`.** A `BEFORE INSERT` trigger has to refuse any colliding insert, because `INSERT OR REPLACE` deletes the old row without running the delete trigger. A trigger cannot tell `DO NOTHING` from `REPLACE`, so the writer checks for the collision itself and inserts nothing for a repeat. The unique constraints stay as the backstop for two writers racing: the loser throws, the handler answers 500, and Stripe's retry lands as a duplicate.
- **Order of rows.** `compareRows` sorts by Stripe's event time, then a fixed rank of the event type, then the status text, then the event id. The status text keeps the latest state of one refund or dispute from depending on which twin's event id was stored first.
- **What was refunded is the sum over refund objects, and the charge total only speaks alone.** A refund is an object with an id, an amount and a status that moves. The latest row per refund id, by the total order, is its state, and `failed` and `canceled` are final and void. The refunded amount is the sum of the amounts of the refunds that are not void, capped at what was paid. `charge.refunded` is a snapshot of the charge at one moment, so it is read only when no refund object has arrived for the payment, and then only the newest snapshot counts, never the largest. No rule compares event seconds to choose between the two sources: Stripe stamps events to the second and delivers in any order, and the first design (larger of the two sums, then newest-by-second) read a buyer who got 1000 back as fully refunded after a full refund failed. In the total order a tie in time, type and status is broken by amount before the event id, so two snapshots in one second give the same answer whichever event id was stored first. While events are in flight the answer may lag. Once all are in it is the same for every order and repetition: `tests/unit/record-money.test.ts` generates refund stories (several refunds, every status path Stripe documents for a refund with its legal transitions, including a bank refund that succeeded and then failed, a status the table does not know, part refunds, charge snapshots, equal and different seconds) and compares with the sum computed from the final state.
- **The contract while events are missing.** The list of who is coming is right once every event for a payment is in. While an event is undelivered it can lag, and no rule over part of the events is right in every case: each one tried traded one wrong case for another, so the sum is not changed again. The reconciliation in task 6.17b closes the gap by reading Stripe. It picks up two cases as its own tests: (D1a) paid 6500, refunds of 1000 and 5500, `charge.refunded` says 6500 and only the first refund's event has arrived, so the list shows `part_refunded` 1000 where the charge total already says `refunded` 6500; (D1b) a full refund goes pending and then fails, `charge.refunded` says 1000 and that refund's own event has not arrived, so the list shows `paid` where the charge total says `part_refunded` 1000.
- **A dispute counts as `disputed` until its latest status is `won` or `warning_closed`.**
- **An unreadable handled event answers 500.** It is retried and shows in Stripe's delivery log, and the record never drops it silently.

## The endpoint is desired state, apart from the links

`npm run stripe:endpoint` (`--apply`, `--check`, `--live`, as the link sync) creates and repairs one webhook endpoint at `<site>/api/stripe/webhook`, tagged `managedBy=workshop-sync`, with exactly `HANDLED_EVENTS` and the API version in `src/stripe/real.ts`. It has its own script, plan and exit code (0 in sync, 2 drift, 1 refused or failed). `stripe:sync`, `stripe:verify`, the cut-off cron and the preview deploy never create, replace or delete an endpoint, never read the password store, and cannot fail because of one. Tests run them against a key that is refused on every `webhook_endpoints` call and require zero such calls.

The first design tied the endpoint to the link sync and to whatever `pass` store the running machine had. The adversary (2026-12-19) found five faults with that one root: a runner with no store read "no secret stored" and replaced the endpoint every ten minutes, a stale secret hid a lost one, two runs made two endpoints, a key without endpoint permission turned every link sync red, and a crash between delete and create left none. Decoupling removes the root. Each rule below closes one.

**The secret says whose it is.** Stripe shows the signing secret once, when it creates the endpoint. The entry in `pass` (`stripe/workshop/sandbox-webhook-secret`, or `live-` with `--live`) has two lines, sent on stdin: the secret, then `endpoint=<id>`. `pass show <entry> | head -n 1` is the secret and nothing else. The secret is never an argument and never printed, and `scrubKeys` hides any `whsec_` value. After `pass insert` the store runs `pass show` and compares, so a save counts only when it reads back.

**Another endpoint at the site's address.** The plan has two parts that never hide each other: the repair of the managed endpoint, and the reports of endpoints the sync did not create. An endpoint counts as at the site's address when it reaches the same webhook route: the address is read with the URL parser, and the scheme, the host (any case), the port (the default one dropped) and the path (a trailing slash dropped) must match, while a query string or a fragment changes nothing. An address that does not parse reaches nothing. The managed endpoint is still matched by its id and its exact stored address, so a trailing slash on it is repaired. A hand-made endpoint is reported whatever its state: `--check` lists each one as drift (exit 2), a dry run stops with exit 1, and `--apply` first repairs the managed endpoint (turning it back on if Stripe disabled it, and the output says it was disabled) and then exits 1 naming the hand-made ones. When the sync owns no endpoint and a hand-made one sits at the address, it makes none, so two never deliver. The command never deletes an endpoint it did not create. The owner deletes it in the Dashboard.

**The store is one of five states, and each has one plan.**

| Store | Plan |
| --- | --- |
| no password store here (no `pass`, no `.gpg-id`) | refuse, exit 1 |
| entry exists and cannot be read (locked, or not in this format) | refuse, exit 1 |
| entry missing, none held by Stripe | create, store |
| entry missing, Stripe holds an endpoint | refuse, unless run with `--apply --recreate`, then replace |
| entry for an id Stripe does not hold | refuse, unless `--recreate`, then replace |
| entry names a live endpoint | keep it, repair its fields, delete any other managed endpoint |

A machine that cannot hold the secret never replaces an endpoint. An entry in another format counts as unreadable, not missing, so the command never overwrites what it does not understand.

**Replace is create, store, verify, then delete.** No crash point leaves zero endpoints, and two endpoints for a moment are safe because the record dedupes on the event id. The next run keeps the endpoint the store names and deletes the rest, so a lost race, a failed save or a crash after the store converges to one with no manual delete. Deleting an endpoint that is already gone counts as done, which is what the loser of two concurrent runs meets. Stripe allows only one signing secret per endpoint, so the one choice for a store that names no live endpoint is to replace all of them: the store holds one entry, so "the endpoint whose id matches the record, else the newest with a stored secret" reduces to the record.

**Recovery.** A missing entry never replaces an endpoint on its own, so a second laptop with an empty store cannot swap the live endpoint by accident. When a save failed after the endpoint was created, the owner runs `stripe:endpoint --apply --recreate` on the machine that holds the store. That creates a new endpoint, stores its secret, and only then deletes the old ones. The Worker keeps the old secret until the owner runs the printed command.

**API version.** Stripe cannot change it. A kept endpoint on another version is still an error that asks for a delete, unchanged from the first design.

**One fallback key for money with no payment intent.** `groupResolver` in `derive.ts` falls back to `object:<id>` for a row that names no payment intent and no charge it can tie. It used to use `charge:<id>` when the row named a charge. That split one refund over two groups when an early copy named no charge and a later copy did, and listed it twice in `unmatched`. A test pins it (`lists one refund once when an early copy named no charge and a later copy named it`). So the two keys could be told apart; only the object key is right. The first payment row per session is the one shown, and a test fixes that for two rows with different buyer emails in both stored orders.

## Who counts as a place

The record keeps everything Stripe says, and "who is coming" counts only this workshop. `ledgerView(rows, scope)` in `src/record/derive.ts` returns two things.

- **`attendees`** holds only checkouts that are payment-mode sessions (`mode = 'payment'`) with either a `payment_link_id` in `scope.linkIds` or a `workshop` label equal to `scope.workshop` (exact, same case, no prefix match), with the refund and dispute state of each.
- **`unmatched`** holds the money events the record cannot tie to such a checkout: refunds, charge-level refund totals and disputes, as `{kind, objectId, paymentIntent, chargeId, amount, status}`, the latest row per object. It is never counted as a place and never shown in the attendee list. It holds money on a dashboard payment, an invoice or a lesson paid some other way, and equally a refund whose payment event never arrived, which is why task 6.17b reconciliation reads it. It does not tell the two apart: a refund for a checkout that is in the record but out of scope is listed too. A refund that arrives before its in-scope payment is unmatched until the payment arrives, and is then folded into that attendee, in any order.

Chosen test and why:

- **Mode must be `payment`.** A setup-mode session records a card, not a place. The brief's third repro was exactly that.
- **Own link, or the label.** The link is the strongest proof, and the caller reads the workshop's links from Stripe (`WORKSHOP_METADATA_KEY` in the link metadata) and passes them in, so an old link of the same workshop still counts. The label is what 6.16 puts on every payment: payment-link `metadata.workshop`, which Stripe copies to the checkout session, so it is in the event the webhook already receives. The label (`payment_intent_data.metadata`) also sits on the payment intent, but `payment_intent.*` events are not handled and the session copy is enough. Either one alone is a safe pass, so a link renamed later, or a session made outside the link, still counts when it names the workshop.
- **No row without a `mode` counts.** A row stored without the column is not proven to be a payment. None exist before 0002 ships.
- **A free booking holds no place.** The record holds a `payment` row for any session Stripe did not call unpaid. A row with amount 0 (Stripe reports a 100 % off order as `paid` with `amount_total` 0) or status `no_payment_required` is a test booking: it is derived as one, listed apart, never numbered and never counted as a place (task 6.26, fixed for the real Stripe shape in 6.34).

Migration `0002_payment_scope.sql` adds the nullable columns `mode` and `workshop`. `0001` is unchanged, `ADD COLUMN` fires no trigger, and the append-only triggers stay. The test fixtures apply every file in `migrations/` in name order.

Tests: `tests/unit/record-scope.test.ts` runs the three repro sessions through the real handler and a real D1, a row-by-row table, and property tests (a place is exactly the rows that pass the test, arrival order changes nothing, rows of other products never change the answer, and bare payment intents, refunds and disputes with no session never change it and are exactly the `unmatched` entries).

## Two databases

- `workshop-payments`, id `70ef8875-8128-41b0-a629-c0753504120a`, is production. It holds real payments, and its rows can never be deleted.
- `workshop-payments-sandbox`, id `b7d94b57-f117-4ea5-87d1-f583d55077f3`, is bound by every preview build, including `npm run preview:deploy`. Test payments land here and nowhere else.
- `src/record/databases.ts` chooses: a preview binds the sandbox by id, a production build binds `workshop-payments` by name. `tests/unit/preview-config.test.ts` proves both.
- Every new migration must be applied to both databases. `npx cf d1 migrations apply` takes the id, not the name. Run it twice from the repository root:
  - `npx cf d1 migrations apply 70ef8875-8128-41b0-a629-c0753504120a`
  - `npx cf d1 migrations apply b7d94b57-f117-4ea5-87d1-f583d55077f3`
- Why by id: `cf` drops a D1 binding that has no id when it uploads a preview, so the preview Worker had no `env.DB` and the status route answered 500. Cloudflare's page on preview resources says to bind a preview by id: https://developers.cloudflare.com/workers/previews/resources/. A database id is an identifier, not a credential.
- `npm run preview:deploy` asks the deployed `/api/record/status` after the upload and exits non-zero when the sandbox cannot read its database. When the route answers 500, the Worker log line `record-status` carries `reason` with the error name and a short message.

## What the owner must switch on

1. Create the D1 database `workshop-payments` and apply the migrations to it and to the sandbox database, as the section Two databases says. The migration folder is `migrations/`, the default, and every file applies in order.
2. Give the sandbox restricted key these permissions: webhook endpoints write (for `stripe:endpoint`), and for reconciliation `event_read`, `checkout_session_read`, `charge_read` and `dispute_read` (see Reconciliation). Until it has them `npm run stripe:endpoint` says which one is missing and exits 1, and a reconciliation run reports the list it could not read as not healed. The link sync does not need them and is not affected.
3. On the owner's laptop, where `pass` is set up, run `npm run stripe:endpoint -- --apply`. Never run it from CI. This is the sandbox endpoint. The live endpoint is the one exception: a live key never reaches a laptop (AGENTS.md rule 4), so `pass` cannot hold its signing secret. The gated `Go live` job makes it with `npm run stripe:endpoint -- --live --apply`, keeps the secret in a private file for that run only (`src/stripe/file-store.ts`), and puts it on the Worker in the same deploy. See `docs/handover/go-live.md`.
4. Put the secret on the Worker. The command prints it: `pass show stripe/workshop/sandbox-webhook-secret | head -n 1 | npx wrangler preview base-config secret put STRIPE_WEBHOOK_SECRET` for the sandbox, which the Preview reads, and `... | npx wrangler secret put STRIPE_WEBHOOK_SECRET` for live. The preview form comes from `owner-editing.md` and is not run. Checked against the Cloudflare docs on 2026-12-19, not run. `cf workers secrets update` takes the value as `--text`, which would put it in the process list.
5. Apply migration `0003_reconcile_runs.sql` with the other two, and set `STRIPE_ACCOUNT_ID` and `APP_ENV` as Worker variables beside the `STRIPE_SECRET_KEY` secret. `src/worker.ts` calls `runReconcileFromEnv(env, controller.scheduledTime)` when `controller.cron` equals `env.RECONCILE_CRON`. `cloudflare.config.ts` registers the schedule and passes it to the Worker as a text binding, because the Worker may not import a file the config imports.
6. Task 6.16 adds an Instagram custom field with the key `instagram`. Until it ships, the Instagram column is empty.

## Reconciliation

**Idiom.** Reconciliation by polling the source of truth: Stripe lists what exists, and every fact is replayed through the one idempotent consumer, `recordEvent` in `src/record/ingest.ts`, the same code path as the webhook. The webhook and the poll cannot disagree about what a row is, and a fact stored twice is refused by the same guard (event id, or object key and type). The run reads the whole ledger once, plans in memory, and a healthy run makes no insert. A second run changes nothing.

**What it reads.** `events.list` over the 30 days Stripe keeps, with the 12 money types (the limit is 20), and in a second call, made last, `customer.updated` (task 6.42, `corrected-email.md`); the completed checkout sessions of each of the workshop's payment links; refunds and disputes created since the earliest of those sessions. The links come from the same link listing the availability route uses, filtered by the workshop label.

**Synthetic events.** A session, refund or dispute read directly is wrapped as an event: `recon:<type>:<object id>[:status]`, type `checkout.session.completed`, `refund.updated` or `charge.dispute.updated`, stamped with `observedAt`, the moment the run looked. A state read at T is newer than anything stored before T and older than anything that happens after, so a real event that arrives late still sorts on the right side of it, and the total order of `compareRows` stays the only judge. A synthetic row is skipped when the record already holds a row with the same object key under any event type. A real event of the same type that arrives later is then a duplicate. A real event of another type for the same state (`refund.created` after a synthetic `refund.updated`) adds a row and changes no answer. `charge.refunded` snapshots are not rebuilt: refund objects cover them, and the snapshot only speaks when no refund object exists.

**Budget, one table (`BUDGET` in `reconcile.ts`).**

| Limit | Value | Why |
| --- | --- | --- |
| `stripeCalls` | 20 | the link lookup (2) plus up to 3 pages each of money events, customer events, refunds, disputes and of sessions per link |
| `d1Queries` | 24 | 1 read, at most `inserts` appends, 1 run-log row |
| `pagesPerList` | 3 | 300 objects a list; a list with more is `complete = false` |
| `inserts` | 20 | the rest is left, in a fixed order (payments, failures, refunds, disputes, email edits newest first), for the next run |

20 + 24 stays under the 50 subrequests of a free Worker invocation. Cloudflare's two limit pages disagree on whether D1 queries count (`workers/platform/limits` against `d1/platform/limits`), so the sum is what is budgeted. The cut-off tick is a separate invocation on its own cron, so the two never share a limit. `tests/unit/record-reconcile.test.ts` counts the Stripe calls and the D1 queries of a worst case and of 0, 25, 49 and 50 buyers.

**Two-part counting rule.** `stripePlaces` is the completed, not unpaid, sessions of the workshop's links as Stripe lists them. `recordPlaces` is how many of those the record holds as an attendee in any state. `unhealed` is: places Stripe has and the record lacks after the run, plus facts that are not a place (a refund, a dispute) that failed to store, were cut by the insert cap or could not be read, plus one for each list that did not reach its end. The status is `ok` only when `unhealed` is 0, the run is complete and the two place counts are equal.

**Status.** `GET /api/record/status` answers `{ state, serverNow, lastRunAt, ageSeconds, stripePlaces, recordPlaces, unhealed, complete }`, no id, name, email or amount, never cached, 200 whenever the run log is readable and 500 when it is not. `state` is `never_ran`, `stale` (older than two periods plus 15 minutes, `status.ts`), `drift` or `ok`. The canary reads it and is red unless `ok`, which needs no key and no paid service. Every run writes a log row, even an empty one, so "ran on time" is visible. A run that cannot start (no key, wrong mode, wrong account, no link list) writes a row that says one fact is not healed, so the status shows drift within one period.

**How far back it sees.** Events: 30 days, as Stripe documents. Sessions, refunds and disputes: the direct lists have no documented retention, so a gap older than 30 days is covered by those lists up to the page cap (300 a list). That is unverified against the real API, because the key cannot read them yet. Beyond the cap the run says so (`complete = false`) and does not claim to be whole.

**Key permissions, one per call.** Read 2026-12-19 at https://docs.stripe.com/keys/permissions-reference: `GET /v1/events` needs `event_read`; `GET /v1/checkout/sessions` needs `checkout_session_read`; `GET /v1/refunds` needs `charge_read`; `GET /v1/disputes` needs `dispute_read`. The link lookup and account check are the ones the availability route already makes. Reconciliation makes no write call.

**Unverified.** CPU time of one run on the free plan (10 ms limit) is not measured. It has not run against the real Stripe sandbox. One workshop in the content folder is assumed: with two, the run does not start, because the run log holds one latest row.

## Privacy

For each payment we keep Stripe's ids, the amount, and the buyer's name, email and Instagram handle. `src/content/pages/privacy.json` says so.

## Reading the hosted record from a laptop

`npm run attendees` (task 6.17c) reads the hosted D1 database with one `fetch`: `POST https://api.cloudflare.com/client/v4/accounts/{account}/d1/database/{db}/query` with a bearer token. The request body is `SELECT_SQL` from `src/record/d1-ledger.ts` and nothing else.

Why this way (read 2026-12-19)

- The token is the read-only guarantee on the server. D1 release notes of 2025-02-04 and 2025-05-02 say the HTTP query endpoint needs D1 Edit to write, so a token with only the account permission **D1 Read** cannot change the record whatever the code does. The code adds a second guard: the reader has no write method, `assertSelectOnly` refuses more than one statement or any statement that is not a `SELECT` or `WITH` before the network call, and the answer must say `meta.changed_db` is false.
- Response shape: `{success, errors[], result: [{results: [rows], success, meta: {changed_db, ...}}]}`. The reader checks it with zod at this boundary.
- Limits page (modified 2026-11-30): 30 seconds per query and 50 MB per result. The reader times out at 30 seconds and the record is far under 50 MB.
- `cf d1 query` makes the same call behind a CLI wrapper, so the command skips it. Wrangler is superseded by `cf`, and neither is needed.

Scope and failures

- No Stripe call is made. A place is matched by the `workshop` label every payment carries since 6.16, with no link ids (`{linkIds: [], workshop: stripeLookupKey}`). Payments made before 6.16 carry no label and are not listed.
- Exit 0 only when at least one attendee prints. Exit 1 when it cannot answer: missing variable, token refused, database not found, migrations not applied, network, unreadable rows, an empty record, or a record with no place for the workshop. Exit 2 for bad arguments, an unknown slug, or a CSV path inside any git checkout or at a symbolic link.
- A CSV path is resolved through the real path of its nearest existing parent, so `..` and symlinked folders cannot lead into the repository. A path that is itself a symbolic link, or sits under any folder holding a `.git` entry (another checkout or worktree), is refused too. The default is the Downloads folder in the home directory, mode 0600.
- The token is never in an error message or in the output. Error text is fixed wording, and the reason (`auth`, `not-found`, `behind`, `network`, `shape`) picks it.

What the owner must have set up: an API token with only D1 Read on the one account, and `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` and `ATTENDEES_DATABASE_ID` in `.env` (`docs/handover/after-a-sale.md`, "Set up once").
