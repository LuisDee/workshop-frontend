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
- The first confirmation stands down with the reason `email-corrected` whenever the record shows a corrected address, before its first try and before each retry. The checkout address is then known to be wrong and may be a stranger's. Standing down sends nothing, so the body under its key does not change.
- A correction back to the checkout address is owed whenever the first confirmation ended without being sent: it stood down, was too old, was skipped, or ran out of retries. It goes out under the first confirmation's key, so Resend drops it if it already took one. Resend holds a key 24 hours. After a first try that may have arrived, the correction is therefore sent only within 23 hours of that try, and later skipped as `key-expired`. The limit is on the time of sending and holds for every attempt, whenever the edit was made.
- A correction is checked against the record as it stands after its claim. If a newer edit replaced the address, it is skipped as `superseded`, and sent if the address comes back.
- An address skipped as `too-old`, `refunded` or `disputed` is checked again when it is typed in again later, against the money as it then stands. A skip sends nothing, so none of these retries can double a message.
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
- **A return to the checkout address more than 23 hours after a first try** that was refused or got no clear answer sends nothing there, though the buyer may never have had it at that address. They did get the corrected one.
- **An edit more than 48 hours old when its payment row is first stored** leaves that buyer with no email: the corrected confirmation is too old, and the first one is too old or stands down. The door list shows the new address.
- **The first confirmation and the organiser notice** read the record once for a batch, as before this task. A refund or an edit recorded during a batch can miss them. A correction reads it again.
- **After a rollback** the earlier Worker knows nothing of corrections. A first confirmation still waiting for a retry goes to the old address, and the door list shows the old address. `docs/handover/go-live.md` says to check `emailsPending` first.
- **Two edits of one customer in one second, with the poll at its limit of 20 rows.** If the limit falls between them, the replaced address can get an email before the next poll stores the other one.
- **Several edits of one customer in one second that return to an earlier address** (wrong, right, next, other, right): every address also appears as a previous one, so the greatest event id wins, which may not be the last edit.
- **A lost write of a `too-old` skip** lets that one correction go out late, once, to the right address.
- **The send limit is per kind.** With 25 of each of three kinds due in one minute, the drain passes 50 requests, and the rest are retried under the same keys. Two kinds could already reach 50 before this change.
- **The address check** in `src/email/kinds.ts` is older than this change and lets some malformed addresses through to Resend, such as one with a doubled or leading dot, or a colon.
- **A bounce still counts as sent** (task 6.43). `correction_log.provider_id` holds the Resend message id, as `email_log` does, so a bounce can be tied to a booking.

## Found in review

Independent review of this change found these. Each has its own test in `tests/unit/email-correction.test.ts`. `tests/unit/email-correction-stories.test.ts` runs 4000 random orders of payments, edits, refunds, drains, faults and time passing (`fast-check`, one seed), about 2 seconds. Some of them start after a first send that was not confirmed.

| Finding | Kind | Caught now by |
| --- | --- | --- |
| A replaced address could still be sent to | a decision made from a read taken before the claim | the read after the claim, the stories test, `scripts/faults/checks/email-correction-replaced-address.mjs` |
| A booking refunded during a batch could get the corrected email | the same | the read after the claim, `email-correction-stale-record.mjs` |
| A lost skip let the old address through on the next run | "a second attempt" read as "something was sent" | the send log is read for what was sent, not for how many attempts there were |
| An address once too old was never sent to again | a skip that sent nothing kept after its reason lapsed | `foldIntent` drops a lapsed skip |
| A payment stored days late reopened its skips on every drain | a rule for one kind of email applied to all, two times under one name | `editedAt` is its own field, only a correction has one |
| A replaced correction could be sent twice a day apart | a reset that forgot sends that may have gone | only a claim answered by a skip counts as nothing sent |
| A return to checkout could repeat a send that was never noted | the same | the 23 hour limit on the first key |
| A refused first try was retried to the address we knew was wrong | a rule for the first attempt where the rule was about the email | the stand-down before every attempt, the stories test |
| A return to checkout could arrive twice once Resend had forgotten the key | a time limit on when the edit was made, not on when we send | the `key-expired` check at each send, the stories test |
| A return to checkout sent nothing when the first email was too old or out of retries | one reason for "not sent" taken for all of them | the listing reads whether it ended unsent, the drain decides the rest |
| A settled dispute or failed refund never let a fresh edit send | the same as the too-old row | `foldIntent` drops a lapsed skip |
| The read-back passed a failed checkout, and could not show a wrong address | a check that asked less than its sentence claimed | the statement in the must-hold 9 tests |

