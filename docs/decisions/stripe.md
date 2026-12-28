# Stripe design, confirmed from Stripe's docs

Read on 2026-12-12. Task 1.1. Phase 6 is built from this file.
Labels: **confirmed** (the page says it), **inferred** (follows from pages, not stated), **unconfirmed** (no page found).
Every URL below was fetched today. The signed-in Stripe server was used read-only, and nothing was created.

## 1. Payment limit on a Payment Link

- **Confirmed.** Set with `restrictions[completed_sessions][limit]`. When the limit is reached the link deactivates
  and buyers cannot pay. A buyer who opens it sees Stripe's default deactivated message, or our own text set with
  `inactive_message`. https://docs.stripe.com/payment-links/customize
- **Confirmed.** A link counts as "paid for" when `checkout.session.completed` fires.
  https://docs.stripe.com/payment-links/customize
- **Confirmed.** The link object returns `restrictions.completed_sessions.limit` and
  `restrictions.completed_sessions.count`, so one read gives places taken. Places left is `limit - count`.
  https://docs.stripe.com/api/payment-link/object
- **Unconfirmed.** Whether two buyers racing for the last place can both pay. The docs only define the count by
  completed sessions. **Inferred risk.** Two sessions opened before the limit is reached may both complete.
  Task 6.9 must settle this by experiment, and the page must not promise "exactly N places".
  **Settled for the sandbox by 6.9 (2026-12-13), see `docs/decisions/capacity.md`:** in 3 of 3 runs only one of two
  buyers who both had a session open was charged, and the other was stopped at submit.
- **Measured by 6.9.** A session already open when the link deactivates cannot pay: the buyer gets "This link can no
  longer accept payments." `count` rose 0.66 to 1.85 s before the buyer reached the success page in 6 of 6 payments.

## 2. Quantity, success URL, and what the success page can know

- **Inferred.** Quantity is fixed when the line item has `quantity=1` and `adjustable_quantity` is not enabled.
  Customers can change quantity only when that option is set. https://docs.stripe.com/payment-links/customize
  The drift check should read the link's line items and fail if `adjustable_quantity.enabled` is true.
- **Confirmed.** Set `after_completion[type]=redirect` and `after_completion[redirect][url]`. The URL may contain
  `{CHECKOUT_SESSION_ID}`, which Stripe fills in. https://docs.stripe.com/payment-links/post-payment
- **Confirmed.** Without a redirect, Stripe shows its own localized confirmation message.
  https://docs.stripe.com/payment-links/post-payment
- **Inferred.** A static success page receives only a session id in the URL. That id proves nothing, because anyone
  can type one. Reading a session needs a secret or restricted key, which a static page cannot hold. The page
  may thank the visitor and tell them to expect a Stripe receipt. It must not claim a paid state.
- **Confirmed.** Stripe's own `checkout.session.completed` webhook is the documented fulfilment signal.
  https://docs.stripe.com/payment-links/post-payment The first version has no webhook (PLAN architecture).

## 3. Sandboxes versus test mode

- **Confirmed.** For new integrations use a general sandbox. The older "test mode sandbox" shares settings with live
  mode, so changes there can affect live mode. Use separate sandboxes for local development and CI. An account
  can have up to five general sandboxes. https://docs.stripe.com/testing-use-cases and https://docs.stripe.com/sandboxes
- **Confirmed.** Keys. Sandbox keys start `pk_test_` and `sk_test_`. Live keys start `pk_live_` and `sk_live_`.
  Restricted keys start `rk_test_` and `rk_live_`. https://docs.stripe.com/keys and
  https://docs.stripe.com/keys/restricted-api-keys The mode guard in 2.3 must accept `sk_` and `rk_` both.
- **Confirmed.** Each sandbox has its own account id, separate from the live account id.
  https://docs.stripe.com/testing-use-cases ("Copy the sandbox account ID") and
  https://docs.stripe.com/sandboxes/dashboard/manage
- **Observed, not in a doc page.** Retrieving the account with the key (`GET /v1/account`, no id) in our sandbox
  returned an `acct_` id plus `country: US` and `default_currency: usd`. The returned account object has no
  `livemode` field. The docs page for retrieve-account only shows the form with an id
  (https://docs.stripe.com/api/accounts/retrieve), so the no-id form is **unconfirmed** in the docs.
- **Inferred.** A script tells mode from the key prefix and account from the id of that account call. Pin both.
  Check the call also works with the narrow keys in section 4, since the permission it needs is unknown.

2026-12-21: the pin for preview, development and test moved to the organiser's sandbox account,
`acct_1Uot77PUNjop5cR2`. She now has her own Stripe account and live payments will run on it, so the test site
follows her account. The guard rule is unchanged, and the dated runs below stay as they were written against the
old sandbox account.
`scripts/preview-deploy.mjs` reads the `pass` entry that holds the sandbox key from `STRIPE_PASS_ENTRY` when it is set and not empty, and otherwise uses `stripe/workshop/sandbox-restricted`.

## 4. Smallest restricted-key permissions

- **Confirmed rule.** Each resource gets None, Read or Write. GET needs read, POST and DELETE need write, and write
  implies read. A wrong key gets a permission error whose body names the permission to add.
  https://docs.stripe.com/keys/restricted-api-keys
- **Inferred from the rule.**

| Key | Resources | Level |
|---|---|---|
| Sync script (creates and updates) | Products, Prices, Payment Links, Coupons, Promotion Codes | Write |
| Drift check (read only) | Products, Prices, Payment Links, Coupons, Promotion Codes, Accounts | Read |
| Availability endpoint | Payment Links | Read |
| Sandbox buy-flow check (6.8), sandbox only | Checkout Sessions | Read |
| Record reader (`events.list`, `checkout.sessions.list`, `refunds.list`, `disputes.list`) | Events, Checkout Sessions, Charges and Refunds, Payment Disputes, Payment Links, Accounts | Read |
| Notification-hook script (`npm run stripe:endpoint`: `webhookEndpoints` list, create, update, delete) | Webhook Endpoints and Event Destinations (Write), Accounts (Read) | Write |

- The 6.8 key reads `GET /v1/checkout/sessions/{id}` (read). Other resources its checks need are **unconfirmed**.
- Everything else stays None. None of these is on Stripe's elevated-risk list (money movement, Connect, key
  management, identity data). https://docs.stripe.com/keys/restricted-api-keys
- **Unconfirmed (task 6.26).** Coupons and Promotion Codes are the labels expected for `POST /v1/coupons`,
  `DELETE /v1/coupons/{id}`, `POST /v1/promotion_codes` and `POST /v1/promotion_codes/{id}`; the overseer has
  confirmed both sandbox keys may already write them. The 403 body names the missing one.
- **Unconfirmed.** The exact Dashboard label for each resource, and whether the account call in section 3 needs
  a permission. Task 6.3 should create the keys in the sandbox, run every call, and record each 403 it sees.
- Live restricted keys are made in live mode and never leave the host that uses them (AGENTS rule 4).
  Sandbox keys can be revealed any time, live keys only once. https://docs.stripe.com/keys

## 5. Driving hosted Checkout in an automated browser test

- **Confirmed.** Stripe says Checkout and the Payment Element "have security measures in place that prevent
  automated testing". It points to mock data and to calling the API in a sandbox instead.
  https://docs.stripe.com/automated-testing
- **Confirmed.** Test cards work in any sandbox payment form. Success `4242424242424242`, generic decline
  `4000000000000002`, 3-D Secure required `4000002500003155`, any future date and any 3-digit CVC.
  https://docs.stripe.com/testing
- **Confirmed.** Use a different card per independent end-to-end scenario, because card state carries across tests.
  https://docs.stripe.com/testing
- **Observed (tasks 6.9 and 6.8, sandbox).** Playwright was not blocked. 6.8 paid with all three test cards in
  80 of 80 runs. See `docs/decisions/sandbox-buy.md`. Live mode is not tried.

## 6. Tax and receipts for a USD seller

- **Confirmed.** Tax is off unless `automatic_tax[enabled]=true`. Stripe Tax is a paid product. It calculates only
  where the seller has an active registration, and otherwise returns zero tax.
  https://docs.stripe.com/payment-links/customize and https://docs.stripe.com/tax/payment-links
  https://docs.stripe.com/tax/zero-tax The seller's country and registrations are still Q1.
- **Confirmed.** Stripe emails a receipt only when **Successful payments** is on under Settings, Business,
  Customer emails, the payment has an email, and the business details hold the required support contact.
  https://docs.stripe.com/receipts
- **Confirmed.** Test payments never send automatic receipt emails. A receipt can be sent by hand from the
  Dashboard. https://docs.stripe.com/receipts So no sandbox run can prove receipt delivery.

## Changes to PLAN.md

1. Tasks 1.1, 1.2, 1.3 and 1.6 name `docs/decisions.md`. This file is `docs/decisions/stripe.md`. Pick one layout
   and update the plan (suggest `docs/decisions/<topic>.md`).
2. Architecture says "Stripe ... sends the receipt". Fix to "sends the receipt once Successful payments is on and
   business support details are set". Add both to task 8.2 and note sandbox sends none.
3. Task 6.8 and test-strategy row 1 run real hosted Checkout from a browser test, nightly. Stripe says Checkout
   resists automation. Fix: make 6.8 a one-off trial first. If it is blocked, drive the sandbox through the
   API only, and keep paid, declined and cancelled flows on the fake (6.2). Release then needs a manual run.
4. Task 6.9 completes two sessions at the last place. Use two real browsers by hand if automation is blocked.
   Section 1 is the question it answers, and the same experiment should time the delay in `count`.
5. Task 5.8 (success page) must not show a "paid" state from the URL. It may only thank and point to the receipt.
6. Task 2.3 guard accepts `sk_` and `rk_`, `pk_` for the browser, and reads the account id from the account call.
7. Task 6.3 sets `automatic_tax` explicitly, on or off, so the drift check can compare it. It also sets
   `after_completion`, `inactive_message` and no `adjustable_quantity`. Add these fields to 6.4.
8. Task 6.6 needs only Payment Links read. Add the table in section 4 to 6.3, 6.4 and 6.6.
9. Test-strategy gate 3 and row 5 treat the cap as exact. Until 6.9 reports, call it "at most N, possibly more".

## Observed with the restricted key (2026-12-12, overseer)

Read-only calls with the sandbox key `workshop-dev` (Products, Prices, Payment Links, Coupons, Promotion Codes
write; Checkout Sessions read):

- List calls on all six resources return 200. Customers and Charges return 403, as intended.
- `GET /v1/account` returns 403 `more_permissions_required` and names the permission: Accounts Read
  (`connected_account_read`). This settles the unconfirmed item in sections 3 and 4: the account call needs
  that permission, so the routing check (tasks 2.3, 6.3, 6.4) needs it on every key that proves its account.
- With Accounts Read added, `GET /v1/account` (no id) returns the account id, country US and currency usd, so
  the no-id form works with a restricted key. The key still gets 403 on Customers.
- The sandbox key has Checkout Sessions write, which is wider than needed. The live keys follow the table in
  section 4 exactly: Checkout Sessions read only.
- Write calls were not tried. Task 6.3 records them.


## Observed by the sync script (2026-12-13, task 6.3)

Run with the sandbox key `workshop-dev` against `acct_1UlmcvDGJ9tJxXeB`. Output is in `docs/evidence/6.3/`.

- **Permission errors met: none.** Every call below returned 2xx with Accounts Read (`connected_account_read`) plus
  Products, Prices, Payment Links, Coupons and Promotion Codes write. If a later key drops one, the adapter fails with
  the call name and Stripe's own message, which names the permission.
- Calls made, reads then writes: `GET /v1/account`; `GET /v1/products/{id}`; `GET /v1/prices` (by product and by
  `lookup_keys[]`); `GET /v1/payment_links` with `expand[]=data.line_items`; `GET /v1/coupons/{id}`;
  `GET /v1/promotion_codes?active=true`; `POST /v1/products` (caller-chosen `id`); `POST /v1/prices` with
  `transfer_lookup_key=true`; `POST /v1/coupons` (caller-chosen `id`, `amount_off`, `currency`, `redeem_by`,
  `duration=once`); `POST /v1/promotion_codes` (`promotion[type]=coupon`, `expires_at`); `POST /v1/payment_links`;
  `POST /v1/payment_links/{id}` (`active=false`); `POST /v1/prices/{id}` (`active=false`);
  `POST /v1/promotion_codes/{id}` (`active=false`).
- **Confirmed by running.** Archiving a price after its link is deactivated works. A new price takes the lookup key
  from the old one in one call. A promotion code with the same text can be created once the old one is inactive.
  The expanded link list returns the line item price id, quantity and `adjustable_quantity`.
- **Price changes.** Stripe's docs (https://docs.stripe.com/products-prices/manage-prices, "Edit a price") say to create a
  new price, switch to it, then set the old one inactive. A link line item cannot change price
  (https://docs.stripe.com/api/payment-link/update). The sync therefore creates the new price with
  `transfer_lookup_key`, creates a new Payment Link, then deactivates the old link and old price. The new link's limit
  is `capacity - sold on the replaced link`, kept in the link's `carried_sales` metadata so the next run expects that
  limit. A changed price also changes the coupon terms, which are immutable, so the coupon id carries its terms and a
  new coupon and promotion code replace the old ones. The buy link URL changes whenever the link is replaced.
- The sync sets `automatic_tax` to off. The seller's tax registrations are still open (Q1), so tax cannot be on.
- `redactKey` in `src/env/guard.ts` prints the last four characters of a key in a guard error. The evidence files hold
  none of the real key.

## Drift check (task 6.4, 2026-12-13)

- `npm run stripe:verify` runs the 6.3 planner against what Stripe holds and reports every field where Stripe differs
  from the workshop file. "In sync" means the plan is empty. There is no second comparison.
- It checks the account id first, then makes read calls only (the gateway it uses has no write methods). It compares
  product name and active, price amount, currency, active and lookup key, link limit, fixed quantity, success URL,
  inactive message, automatic tax, active and promotion codes allowed, coupon amount, currency and `redeem_by`, and
  promotion code state, coupon and expiry. A link that Stripe closed because it sold out is not drift. A link someone
  closed by hand while places are left is.
- Exit code 0 means in sync, 2 means drift (one line per field: object, field, file value, Stripe value), 1 means the
  run failed. `npm run stripe:sync -- --apply` puts every drifted field back. A coupon cannot be edited, so the sync
  deactivates its promotion codes, deletes the coupon and makes it again.

## What checkout collects (task 6.16, 2026-12-19)

Both links (early bird and standard) carry four desired fields, built once in `checkoutCollection` in `src/stripe/desired.ts`:

- `name_collection.individual` enabled and not optional: the buyer cannot pay without a name.
- `customer_creation=always`: every buyer becomes a Customer, so Steph can export attendees from the Customers list.
- `payment_intent_data.metadata.workshop` set to the workshop lookup key (the same key as the link metadata), so Payments can be told apart by workshop. Stripe replaces the whole metadata object on update, so the sync always sends all of it.
- `custom_fields`: one optional text field, key `instagram`, label "Instagram handle". The whole array is sent on update.

All four are updatable on an existing Payment Link (stripe 23.3.0 `PaymentLinkUpdateParams`). A link that lacks them gets one in-place update, so no link is replaced, the buy address stays, and the paid count and the place limit are untouched. Matching and replacement still use only the price and the waiver setting.

Email stays required without any setting: a Payment Link always collects an email. Tests pin that no create or update body sets `customer_email`, `customer`, `customer_update` or `payment_method_collection`, and that no custom field is keyed `email`.

## Free test booking (task 6.26, 2026-12-20)

One more Payment Link (the test link, role `test`, marker `test_booking=true`, promotion codes allowed, limit from
the content file), one 100% coupon and one Stripe-generated promotion code. The two public links keep
`allow_promotion_codes=false`. The code value is never read into the repository: `ObservedPromo` has no `code`
field and the real adapter does not map it.

| Question | Answer | Source |
|---|---|---|
| Does a Payment Link in payment mode finish a 100% off order with no card asked for? Any link setting? | Yes. Checkout collects no payment method when the total is 0. Payment Links support no-cost orders by default on accounts created after 2023-08-17; an older account turns it on in Dashboard Checkout settings (3-day grace to undo). No Payment Link parameter exists or is needed. Checkout Sessions need API version 2023-08-16 or later; this project pins `2026-11-18.endive`. | https://docs.stripe.com/payments/checkout/no-cost-orders (read 2026-12-20) |
| Sandbox | A sandbox Payment Link applies a total-to-zero discount only when opened with `prefilled_email` whose local part ends `+no_cost_orders` (for example `name+no_cost_orders@example.com`). | same page |
| Does `checkout.session.completed` fire, and what does it carry? | The page says to fulfil no-cost orders from `checkout.session.completed` and that a free session has no PaymentIntent. Proved on the sandbox account on 2026-12-21: the completed free session has `status: complete`, `mode: payment`, `payment_status: "paid"` (not `no_payment_required`), `amount_subtotal: 6500`, `amount_total: 0`, `total_details.amount_discount: 6500`, `payment_intent: null`, and metadata keys `test_booking` and `workshop`. The record decides a test booking from `amount === 0`, and still accepts `no_payment_required`. | same page; sandbox read 2026-12-21 |
| Does `customer_creation: 'always'` still give a customer, and are name, email and the custom field still collected? | The page says a free session creates a Customer when none is set. Name, email and the Instagram field being collected is **unconfirmed**. | same page; rest unconfirmed |
| Does a no-cost session count toward `restrictions.completed_sessions`? | **Unconfirmed.** The plan does not rely on it: the test link has its own limit, and a link Stripe has closed at its limit counts as done. | none |
| Can a deleted coupon id be reused, and what happens to its promotion codes? | **Unconfirmed.** Only the wrong-terms path deletes a coupon (someone changed it in the Dashboard). If Stripe refuses the same id, the sync fails loudly and `stripe:verify` keeps showing the drift. The fake assumes the codes go with the coupon. | none |
| Does a coupon read return `applies_to`? | Only when expanded. The Coupon object lists `applies_to` as an includable field, so `getCoupon` sends `expand[]=applies_to`. Without it the product list reads empty and the sync would rebuild a correct coupon on every run. | https://docs.stripe.com/api/coupons/object (read 2026-12-20) |
| Restricted-key permissions | Sync: Coupons and Promotion Codes Write, added to section 4. Drift check: Coupons and Promotion Codes Read (already listed). The checkout redirect and the availability endpoint read links and prices only (`observeSelling`), so they need no Coupons permission. Label names are unconfirmed. | section 4 |

Behaviour the sync keeps (all derived from what Stripe holds, so a rerun or a crash after any one write
converges):

- The coupon id is `test-<lookup key>-<limit>`, so its terms live in its id. Wrong terms (not 100%, not limited
  to the product, no cap, not marked `managed_by=workshop-sync`) mean: switch its codes off, delete it, make it
  again.
- Promotion codes cannot be deleted. One that is used up or expired is done and never brings a new one. Of two
  owned active codes the lowest id stays. Every other active code on the account is switched off.
- Switch off (content file, or the workshop not on sale): the test link and the owned code are switched off, the
  coupon stays. A test link Stripe closed at its limit is not drift.
- 2026-12-28: the workshop file has it off. The real-money test was done on 2026-12-21, and a paid purchase on this link is outside the public place limit. The next `Live set-up` closes the link and the code. A sandbox rehearsal of the free booking needs it on in a local copy of the file.
- The test link never counts toward capacity: the shares, the places left, the sold-out switch and the
  availability endpoint ignore it. A paid purchase through it (no code) is a real booking in the payment record.
- Script output says only that the code exists and that the account holder reads it in the Stripe Dashboard
  under Coupons. It also does not print the test link address; find it in Dashboard Payment Links.
- 2026-12-21: A run that fails after it closed links reads the links again and reopens a closed link only when its tier is still on sale and no link of that tier is live, then prints `restored: <link id>` for each and exits non-zero with the original error. A link closed by the early-bird cut-off or by a finished sale stays closed, and a create whose answer was lost is never doubled.
- 2026-12-21: A run that stops on `StaleBundle` or on "did not settle" does not reopen links. A stale Worker holds a different workshop file than the account, so a link it closed or would reopen may belong to the wrong file. A run that never settled sees another writer changing the same links, so a reopen would race it. Only a swap close (an old link replaced by a new one, tagged `swap` in the plan) is ever reopened, so a close for a sold-out tier, a finished sale or the early-bird cut-off stays closed.
- 2026-12-21: The scheduled run never closes a link the plan marks `swap`. After a failed and restored operator swap the Worker holds the new file, so its plan sees the reopened link as superseded and keeps its close but drops the create (the clock part only), which would leave the tier with no live link. Clock closes (cut-off, sold out, off sale) carry no `swap` and still pass.
