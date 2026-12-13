# After a sale

This page is for Steph. You use the Stripe Dashboard app on your phone. Each step gives the phone taps first and a desktop note where it differs.

A payment link is the web address that opens Stripe's checkout for the workshop. The Buy button on the page is that address. Stripe holds the money and the buyer's details. Our page holds none of them.

Run 2026-12-13 in the Stripe sandbox, which is a practice copy of your account with fake cards. The phone app shows live data only (Stripe says so on its mobile page). So every phone step below is read from Stripe's docs, and the "Owner does once" steps are for you to try on your own phone with a real or test payment.

## Checklist

**Rehearsed here** (read from the sandbox with a read-only key, evidence in `docs/evidence/8.7/`)

- [x] The workshop link counts 3 paid sessions and answers 47 places left of 50.
- [x] Each paid session holds an email and a name. Four unpaid sessions hold neither.
- [x] The payments carry no workshop label, so the Payments list cannot be filtered by workshop.
- [x] The key cannot read refunds, charges, customers or disputes, and it was not widened.

**Owner does once** (one box per step, in the Dashboard)

- [ ] Step 1. Export the attendee CSV and check it has name and email columns.
- [ ] Step 2. Turn on the email for successful payments, and the phone notification for new payments.
- [ ] Step 3. Refund one sandbox payment in full, and check the refund email setting.
- [ ] Step 4. Read the place count after that refund (step 4 says how).
- [ ] Step 5. Deactivate and activate the sandbox link, and read the page.
- [ ] Step 6. Open the Disputes tab once so you know where it is.

## 1. See who paid

On your phone

1. Open the Stripe app and tap **Payments**.
2. Tap a payment to see the amount, the time, the buyer's email and the buyer's name.

For one workshop only, open the link instead

1. On a computer, go to **Payment Links** and click the workshop link.
2. Click **Payments and analytics**, then **Recent payments**.

The Payments list has no workshop filter. Our payments carry no workshop label (observed). The label sits on the link and on the checkout session only. Use the link page above, or filter the Payments list by date. Stripe says the link's analytics can lag by up to 18 hours and are not available in a sandbox.

Export the attendee list (computer only)

1. Go to **Payments**, set the date range, and click **Export**.
2. Pick **CSV**. Stripe emails or downloads the file.
3. Open it and find the name and email columns.

Stripe's guest customer page says guest data is left out of the Payments export. Our buyers are guests (no customer was made, observed). If the CSV has no email column, open **Customers**, then the **Guests** tab, and click **Export** there. This is the first "Owner does once" box.

Where the name and email come from

- The email is a required field on the checkout. All 3 paid sessions had one.
- The checkout does not ask for a name. The 3 paid sessions had one anyway, taken from the card details. A wallet payment may give a different name, or none.

Change request, to be made through the content and sync files and not in the Dashboard. Ask the editor to make the sync add these fields to the link in `src/stripe/real.ts` and `src/stripe/desired.ts`, then run the sync.

- `name_collection[individual][enabled]=true`, so every buyer types a name.
- `customer_creation=always`, so every buyer becomes a Customer you can export and email.
- `payment_intent_data[metadata][workshop]` set to the lookup key, so the Payments list can be told apart by workshop.

Read each name in the Stripe Payment Links API reference before the change. Changing a link's fields may replace the link, and the Buy address changes when it does.

## 2. Get told on each sale

By email

1. On a computer, click your profile icon, then **Personal details**.
2. Under notifications, turn on the email for successful payments.

Stripe's post-payment page says you get an email after your first payment, and that you set the rest here. The exact label is unverified. Look for the word **payments**.

On your phone

1. Open your phone's **Settings**, then **Notifications**, then **Stripe**, and allow notifications.
2. In the app, open its notification settings and turn on **New payments**. Also turn on **Disputed payments**.

Stripe lists these push types. Daily summary, new payments, new customers, disputed payments, deposited transfers.

## 3. Refund one person

On your phone

1. Tap **Payments**, then tap the payment.
2. At the bottom, tap **Refund**.
3. The amount is the full price. To refund part, change the amount and choose a partial refund.
4. Confirm.

On a computer

1. Go to **Payments**. Click the three dots (**...**) next to the payment, then **Refund payment**.
2. Change the amount for a partial refund. Pick a reason. If you pick **Other**, write a note. Click **Refund**.

What happens

- The money goes back to the same card. It cannot go anywhere else.
- Stripe keeps its processing fee. Stripe says the processing fees from the original payment are not returned. You lose that fee on each refund.
- The buyer sees it on their card statement about 5 to 10 business days later. A refund made soon after the payment may instead make the charge vanish from the statement.
- Stripe emails the buyer only if the payment belongs to a Customer with an email, and **Email customers for refunds** is on at `dashboard.stripe.com/account/emails`. Our buyers are guests, so Stripe will most likely send nothing. Write to the buyer yourself.
- You can cancel a card refund from the Dashboard within 30 minutes of making it (**Cancel refund**).

Try it once in the sandbox on one of the three test payments. The rehearsal key cannot refund, so no refund was run here.

## 4. Does a refund free a place?

No. A refund does not free a place. This is inferred from Stripe's docs and not observed.

- The link counts completed checkout sessions. A refund acts on the payment and says nothing about the session.
- Today the count reads 3 of 50 with 47 places left (observed).
- The rehearsal key cannot refund, so the count after a refund was not read.

Settle it once, in the sandbox only

1. Refund one of the three sandbox payments (step 3).
2. Wait one minute.
3. Open `/api/availability/beginner-heels-workshop` on the site, or run `npm run stripe:verify`.
4. Read `count`. If it is still 3, a refund frees nothing. If it is 2, tell the owner. This page is wrong.

To give the place back when the count stays

1. Ask the editor to raise `capacity` by 1 in `src/content/workshops/beginner-heels-workshop.json`.
2. The sync then raises the link's limit by 1. It sets the limit to capacity minus the sales it carries over. The count stays, the places left rise by 1.
3. Raising capacity also changes the capacity shown anywhere the page prints it. Say so in the pull request.

## 5. Close sales by hand and reopen them

Close

1. In the app, tap **Payments**, then **Payment Links**.
2. Tap the workshop link, then tap **Deactivate**. There is no confirmation.

On Android, the app cannot do this. Use a computer. Go to **Payment Links**, click the three dots next to the link, then **Deactivate**.

Reopen

1. In the app, open the same link and tap **Activate** at the bottom.
2. On a computer, Stripe's docs say reactivation is by the API. Use the phone app, or ask the editor to run the sync.

What the page does

- A buyer who presses Buy on a closed link sees Stripe's text, "Sorry, Beginner Heels Workshop is sold out."
- The page reads a hand-closed link as sold out. Within 30 seconds the page shows "Sold out", and reopening the link restores the Buy button. This comes from the code and `docs/decisions/capacity.md`. It was not driven on the sandbox link, because that link is the real one.

Warning. The sync treats a link closed by hand, with places left, as drift, and puts it back open (`docs/decisions/stripe.md`, drift check). Do not let anyone run `npm run stripe:sync -- --apply` while you want sales closed. Setting `status` to `sold-out` in the content file changes the page only. It does not close the Stripe link. This is a gap, reported to the owner.

## 6. A dispute arrives

1. Do not refund the payment first. Stripe says to accept or counter the dispute instead, so the buyer is not paid twice.
2. Open the **Disputes** tab in the app or Dashboard and read the reason and the deadline. You have 7 to 21 days. Miss it and you lose.
3. If the buyer is right, tap **Accept dispute**. This refunds them and cannot be undone.
4. If not, tap **Counter dispute**, attach the checkout record and any messages with the buyer, and send once. You cannot edit it afterward.
5. Stripe charges a dispute fee whichever way it ends. The card issuer can take up to 3 months to decide.

## If something looks wrong

- The page says "limited places" and shows no number. Stripe could not be read. Wait a minute and reload. The Buy button still works.
- A buyer says they paid and you see no payment. Search **Payments** by their email. Check the **Failed** and **Incomplete** filters.
- The count is higher than the people you can list. Open the link's **Recent payments** and compare.
- A refund shows "pending". Your Stripe balance is too low. It completes once you have funds, or fails after 45 days.
- The Buy button stops working. Do nothing in the Dashboard. Tell the owner.
- Never create or edit a product, price or link by hand. Ask the editor to change the content file.

## Sources

Read on 2026-12-13.

- https://docs.stripe.com/refunds (refund steps, fee, timing, refund email conditions, cancel a refund)
- https://docs.stripe.com/payment-links/post-payment (track payments, notification preferences, link metrics, refund timing)
- https://docs.stripe.com/payment-links/share (deactivate a link, reactivation)
- https://docs.stripe.com/payment-links/customize (payment limit, name collection, address, custom fields)
- https://docs.stripe.com/dashboard/mobile (mobile app: refund, activate or deactivate links, push notifications, live data only)
- https://docs.stripe.com/payments/checkout/guest-customers (guest customers, export from Customers, not from Payments)
- https://docs.stripe.com/disputes/responding (dispute steps, deadline, accept or counter)
- docs/decisions/stripe.md, capacity.md, docs/evidence/8.7/ (this repository)
