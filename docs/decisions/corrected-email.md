# A buyer's corrected email (task 6.42)

**Goal.** An organizer corrects a buyer's email once, on the customer's page in Stripe. The door list shows the new address and the confirmation goes to it once. Nothing else changes.

## The idiom

The same idempotent consumer as the payment record, over one more event type, with an insert-only projection and newest write wins. Stripe says delivery order is not guaranteed, so the order comes from the record and not from arrival.

Read 2026-12-29:

- `customer.updated` fires on a change to a customer, and `data.previous_attributes` holds the old values of the changed fields: https://docs.stripe.com/api/events/object.md and https://docs.stripe.com/api/events/types.md
- Delivery order is not guaranteed: https://docs.stripe.com/webhooks.md
- A restricted key needs read access to an event's resource unless it can write webhooks: https://docs.stripe.com/events/how-events-work.md and https://docs.stripe.com/events/manage-webhook-endpoints.md
- Resend keeps an idempotency key 24 hours and answers 409 when the body differs: https://resend.com/docs/dashboard/emails/idempotency-keys

## Choices

| Question | Choice | Rejected, and why |
| --- | --- | --- |
| How the site hears | `customer.updated` from the half-hour events poll. The webhook is a later speed-up | Polling `customers.list`: needs Customers read for certain, and lists every customer on each run. Webhook only: the live endpoint does not send this type |
| Listing it | Its own `events.list` call, last | Adding the type to the money list: if the key may not read customers, payment healing could stop with it |
| What counts | Only an event whose `previous_attributes` has `email` | Comparing with the record: a name edit on a customer whose email already differs would send |
| Storage | Two new insert-only tables, `email_changes` and `correction_log` (migration 0006) | A new kind in `payment_events`, `email_outbox` and `email_log`: their `CHECK` lists need a table rebuild with live rows |
| What is owed | Worked out from the record at each drain, one for each booking and address | A trigger writing an intent: the same customer's change can arrive before the payment row |
| Order of two edits | Newest event second. In one second, the address no other edit replaced, then the event id | Arrival order: wrong by design |

## What is sent

- One corrected confirmation for each booking and address. The address is compared and sent in lower case.
- It is the same message as the first confirmation, under the key `corrected-confirmation:<session>:<hash of the address>`.
- While no send of the first confirmation is on record, it stands down with the reason `email-corrected`. Once one is on record, its retries keep the checkout address, so the body under its key never changes.
- A correction back to the checkout address goes out under the first confirmation's key. A send that was taken but never confirmed is then dropped by Resend instead of arriving twice. If the first one may have gone more than 6 hours before the edit, nothing is sent.
- A correction is checked against the record as it stands after its claim. If a newer edit replaced the address, it is skipped as `superseded`, and sent if the address comes back.
- An address skipped as `too-old` is tried again when it is typed in again later. A skip sends nothing, so neither retry can double a message.
- The 48 hour age limit counts from the edit.
- Refunded and disputed bookings, other products and unsendable addresses are recorded as skipped. Test bookings behave as for the first confirmation.
- No organiser notice changes or repeats.

## How long it takes

The poll runs at minutes 11 and 41, and the email drain runs every minute. The worst case by the poll is about 31 minutes, worked out from the schedule. It is longer when a run stores its limit of 20 rows. Payments are stored first. Once the webhook endpoint sends `customer.updated`, it takes seconds.

## A confirmation sent by hand

`docs/handover/go-live.md` marks it with one row in `correction_log` before the customer is edited. The row says the address already has its confirmation, so the edit updates the list and sends nothing.

## Rehearsal in Stripe test mode

`scripts/rehearse-corrected-email.mjs` runs the built Worker on this computer against a local database and a local mail catcher. It takes the key from `STRIPE_SECRET_KEY`, refuses anything but a test key of the pinned sandbox account, never prints it, and archives what it makes. It needs Mailpit and Playwright's Chromium.

```
npm run rehearse:corrected-email                 # the API makes the edit
npm run rehearse:corrected-email -- --dashboard  # it waits while a person edits in the Dashboard
npm run rehearse:corrected-email -- --standin    # no key: a local stand-in for Stripe
```

Run `--dashboard` once. Only that proves a Dashboard edit creates the event. The key needs write on Products, Prices, Payment Links and Customers, and read on Events, Checkout Sessions, Refunds and Disputes.

The same steps by hand, if the script cannot run: buy a test ticket with a wrong address, wait for the poll, change the customer's email in the test Dashboard, open the event list and check that `customer.updated` shows `previous_attributes.email`, wait for the next poll, read the door list, and read the message.

## Gaps

- **Not proven against real Stripe** until the rehearsal runs: that a Dashboard edit creates the event, and what a restricted key without Customers read gets (a refusal or an empty list). The sandbox key that can write webhooks cannot show this.
- **Every customer's edit is stored**, also a lesson buyer's, because the payment row may arrive after the edit. Old and new address are kept.
- **More than 300 `customer.updated` events in 30 days** hits the list cap and the status reads `drift`. The newest are still read first.
- **A send replaced mid-retry** and restored more than 6 hours later is recorded `failed` with no new try.
- **Two edits that undo each other within one second** cannot be ordered: Stripe stamps whole seconds. The greatest event id wins.
- **A return to the checkout address more than 6 hours after** a first send that was never noted sends nothing, though that send may not have arrived.
- **The first confirmation and the organiser notice** read the record once for a batch, as before this task. A refund recorded during a batch can miss them. A correction reads it again.
- **A bounce still counts as sent** (task 6.43). `correction_log.provider_id` holds the Resend message id, as `email_log` does, so a bounce can be tied to a booking.

## Found in review

The cross-review (Codex, 2026-12-29) found these. Each has its own test in `tests/unit/email-correction.test.ts`. `tests/unit/email-correction-stories.test.ts` runs 4000 random orders of payments, edits, refunds, drains, faults and days passing (`fast-check`, one seed), about 2 seconds. A second round reviewed the fixes and found the last three.

| Finding | Kind | Caught now by |
| --- | --- | --- |
| A replaced address could still be sent to | a decision made from a read taken before the claim | the read after the claim, the stories test, `scripts/faults/checks/email-correction-replaced-address.mjs` |
| A booking refunded during a batch could get the corrected email | the same | the read after the claim, `email-correction-stale-record.mjs` |
| A lost skip let the old address through on the next run | "a second attempt" read as "something was sent" | the send log is read for what was sent, not for how many attempts there were |
| An address once too old was never sent to again | a skip that sent nothing kept after its reason lapsed | `foldIntent` drops a lapsed skip |
| A payment stored days late reopened its skips on every drain | a rule for one kind of email applied to all, two times under one name | `editedAt` is its own field, only a correction has one |
| A replaced correction could be sent twice a day apart | a reset that forgot sends that may have gone | only a claim answered by a skip counts as nothing sent |
| A return to checkout could repeat a send that was never noted | the same | the 6 hour window on the first key |

