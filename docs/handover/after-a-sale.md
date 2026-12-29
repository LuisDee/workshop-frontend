# After a sale

This page is for Steph. You use the Stripe Dashboard app on your phone. Each step gives the phone taps first and a desktop note where it differs.

A payment link is the web address that opens Stripe's checkout for the workshop. The Buy button on the page is that address. Stripe holds the money and the buyer's details. Our page holds none of them.

Run 2026-12-13 in the Stripe sandbox, which is a practice copy of your account with fake cards. The phone app shows live data only (Stripe says so on its mobile page). So every phone step below is read from Stripe's docs, and the "Owner does once" steps are for you to try on your own phone with a real or test payment.

## Checklist

**Rehearsed here** (read from the sandbox with a read-only key, evidence in `docs/evidence/8.7/`)

- [x] The workshop link counts 3 paid sessions and answers 47 places left of 50.
- [x] Each paid session holds an email and a name. Four unpaid sessions hold neither.
- [x] The payments carried no workshop label. Since task 6.16 every payment carries one (see section 1).
- [x] The key cannot read refunds, charges, customers or disputes, and it was not widened.

**Owner does once** (one box per step, in the Dashboard)

- [ ] Step 1. Export the attendee CSV and check it has name and email columns.
- [ ] Step 2. Turn on the email for successful payments, and the phone notification for new payments.
- [ ] Step 3. Refund one sandbox payment in full, and check the refund email setting.
- [ ] Step 4. Read the place count after that refund (step 4 says how).
- [ ] Step 5. Deactivate and activate the sandbox link, and read the page.
- [ ] Step 6. Open the Disputes tab once so you know where it is.

## 1. See who paid

### The command (first way)

On the laptop, in the repository folder, run:

```
npm run attendees
```

It reads the payment record our site keeps in Cloudflare and prints one row per buyer for the workshop. With more than one workshop, add its name: `npm run attendees beginner-heels-workshop`. It only reads. It cannot change or delete anything, because the token you give it can only read.

What each column means

- **name, email, instagram**: what the buyer typed at checkout. Instagram is blank when they left it empty.
- **paid**: what the buyer paid for this place.
- **refunded**: how much of it went back to them.
- **state**: `paid` means the money is with you. `part_refunded` means some of it went back. `refunded` means all of it went back. `disputed` means the buyer's bank is contesting the payment (see section 6). `failed` means the payment did not go through, so nobody is coming.
- **session**: Stripe's reference for that checkout. Paste it into the Stripe search box to open the payment.

The header says how many rows it read, when the newest event arrived, and which database it read. Check the newest time looks right after a sale.

Money with no place

Below the list there may be a block called **MONEY WITH NO PLACE**. It is money, not people. It is a refund or a dispute that the record cannot tie to a payment for this workshop, for example a refund on a payment made in the Dashboard, on a lesson, or whose payment message has not arrived. Nobody in that block is coming. Do not count it. If the block holds an amount you do not recognise, tell the owner.

When it says it cannot answer (it then exits with an error, never an empty list)

- "Missing in .env": one of the three values in "Set up once" is not set. The message names it.
- "Cloudflare refused the API token": the token is wrong, expired or lacks the permission D1 Read.
- "no database with that id": `ATTENDEES_DATABASE_ID` is wrong.
- "Run the migrations: record is behind": the database lacks a newer table change. Tell the owner.
- "Could not reach Cloudflare": check the internet and run it again.
- "The record is empty": nobody has paid yet, or the payment messages from Stripe are not arriving. If you know someone paid, tell the owner.
- "none is a place for <workshop>": the record has payments, but all are for something else. The message says how many.

Save it as a spreadsheet

Run `npm run attendees -- --csv`. It writes `attendees-<workshop>-<date>T<time>.csv` in your **Downloads** folder and says where. It never overwrites a file, so every run makes a new one. Add a path to choose another place: `npm run attendees -- --csv ~/Desktop/list.csv`. The command refuses any path inside a git checkout, and any path that is a symbolic link. Never copy this file into the repository or any project folder: it holds buyers' names and emails, and the repository is public.

A name or handle that starts with `=`, `+`, `-` or `@` gets an apostrophe in front, so the spreadsheet shows it as text and never runs it. Every Instagram handle starts with `@`, so you will see `'@handle`. That is expected.

Set up once (owner)

1. In Cloudflare, open **Manage account**, then **Account API tokens**, then **Create token**. Give it only the account permission **D1 Read**, scoped to this one account. No other permission.
2. Copy the account id and a database id from the Cloudflare dashboard. `npm run attendees` reads whichever database `ATTENDEES_DATABASE_ID` names. Use `70ef8875-8128-41b0-a629-c0753504120a` (`workshop-payments`) for real attendees, and `b7d94b57-f117-4ea5-87d1-f583d55077f3` (`workshop-payments-sandbox`) for test payments. See the section Two databases in `docs/decisions/payment-record.md`.
3. Put three lines in the `.env` file in the repository folder (it is never committed): `CLOUDFLARE_API_TOKEN=`, `CLOUDFLARE_ACCOUNT_ID=` and `ATTENDEES_DATABASE_ID=`, each followed by its value. `.env.example` lists the names.

Places are matched by the workshop's label, which every payment carries since task 6.16. A payment made before then has no label and does not show up here. Use the Stripe steps below for those.

### In Stripe (phone and Dashboard)

Every buyer now gives a name and an email, and may add an Instagram handle. Every buyer becomes a Customer, and every payment carries the workshop's label. This was set up on 2026-12-19 for both links (standard and early bird) and checked in the sandbox with two test purchases (`docs/evidence/6.16/`).

On your phone

1. Open the Stripe app and tap **Payments**.
2. Tap a payment to see the amount, the time, the buyer's email and the buyer's name.
3. For the Instagram handle, scroll down the payment to the checkout details. It is blank when the buyer left it empty. The handle is read from the checkout session through the API. The exact place in the app is unverified.
4. To list everyone, tap **Customers**. Each buyer is there with their name and email.

For one workshop only

1. On a computer, go to **Payments** and add the filter **Metadata**, key `workshop`, value the workshop's label (for the January workshop it is `beginner-heels-2027-01-23`). The label is on every payment (observed). That the Payments list offers a metadata filter is unverified.
2. Or open **Payment Links**, click the workshop link, then **Payments and analytics**. Stripe says the link's analytics can lag by up to 18 hours and are not available in a sandbox.

Export the attendee list (computer only)

1. Go to **Customers**, click **Export**, and pick **CSV**. Stripe emails or downloads the file.
2. Open it and find the name and email columns.
3. The Instagram handle is not a Customer column. Export it from **Payments**, set the date range, click **Export**, and look for the checkout custom field column. This is unverified. If the column is missing, read the handle on each payment.

Where the details come from

- The email is required at checkout.
- The name is required at checkout. The buyer cannot pay without it.
- The Instagram handle is optional. The buyer can leave it empty and still pay.

## 2. Get told on each sale

By email

1. On a computer, click your profile icon, then **Personal details**.
2. Under notifications, turn on the email for successful payments.

Stripe's post-payment page says you get an email after your first payment, and that you set the rest here. The exact label is unverified. Look for the word **payments**.

On your phone

1. Open your phone's **Settings**, then **Notifications**, then **Stripe**, and allow notifications.
2. In the app, open its notification settings and turn on **New payments**. Also turn on **Disputed payments**.

Stripe lists these push types. Daily summary, new payments, new customers, disputed payments, deposited transfers.

### The site's own note on each sale

When email is switched on, the site sends you and Deja one short note for each paid booking. The subject reads `Booking 12 of 55: <workshop title>`. It says how many places are taken now, the buyer's name and Instagram handle (or "not given"), the ticket (early bird or standard), the amount, and the time of payment in Los Angeles. It does not carry the buyer's email address. You and Deja get the same message, so each of you sees the other's address in it. The list of who receives it is a Worker value, `ORGANISER_EMAILS`, which the owner sets outside the repository (see `docs/decisions/email.md`). With no list set, nothing is sent and nothing breaks. Bookings made before the note was switched on get no note, on purpose. A refund sends no note: read it in the Stripe app, and run `npm run attendees` to see who is still coming. The booking number never changes after a refund, but the places taken now does.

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
- Stripe emails the buyer only if the payment belongs to a Customer with an email, and **Email customers for refunds** is on at `dashboard.stripe.com/account/emails`. Buyers are now Customers with an email, so Stripe sends it when that setting is on. This was not tried. Check the setting once.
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
3. Open `/api/availability/beginner-heels-workshop`.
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

## 7. A buyer typed the wrong email

Change the email once, on the buyer's page in Stripe. The site then does the rest.

On your phone

1. Open the Stripe app and tap the **Customer** icon.
2. Tap the buyer. Search by name if the list is long.
3. At the bottom, edit their details.
4. Change the email and save.

On a computer

1. Go to **Customers** and click the buyer's name.
2. Choose **Actions**, then **Edit information**.
3. Change the email and click **Update customer**.

What happens

- Within about half an hour, the door list and `npm run attendees` show the new email.
- The confirmation goes to the new email, one time. Editing again to another email sends one confirmation to that one too. Going back to an email that already got it sends nothing.
- Changing a name, a phone number or anything else sends nothing.
- A refunded or disputed booking gets no email. The list still shows the new address.
- A change that the site first reads more than 2 days later updates the list and sends nothing.

Good to know

- Edit the existing buyer. Do not add a new customer or delete one. A new customer is not tied to any booking.
- Each checkout makes its own customer. A person who bought twice has two entries. Edit each one.
- We are not told yet when an email bounces. Ask the buyer to say when it arrives.
- If the site already shows the right email after half an hour but nothing arrived, ask them to check spam, then tell the owner.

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
- https://docs.stripe.com/api/payment-link/update (the fields the sync updates in place)
- https://docs.stripe.com/dashboard/mobile (mobile app: refund, activate or deactivate links, push notifications, live data only)
- https://docs.stripe.com/payments/checkout/guest-customers (guest customers, export from Customers, not from Payments)
- https://docs.stripe.com/disputes/responding (dispute steps, deadline, accept or counter)
- docs/decisions/stripe.md, capacity.md, docs/evidence/8.7/ (this repository)
