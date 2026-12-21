# Buying through the real sandbox Checkout (task 6.8)

Evidence is in `docs/evidence/6.8/`. Run on 2026-12-13 against sandbox account `acct_1UlmcvDGJ9tJxXeB`.

## Result

Headless Chromium driven by Playwright paid on the hosted Stripe Checkout with all three test cards. Stripe did not
block it. In 20 runs of four cards each (success, decline, 3-D Secure completed, 3-D Secure failed), 0 of 80 failed.
The raw rows are in `docs/evidence/6.8/results-20-runs.jsonl`. A run takes 3.6 to 14 seconds.

So the answer to the question in `stripe.md` section 5 is: in the sandbox, from this laptop, an automated browser
can pay reliably enough to be a test. This is a sandbox result only. It says nothing about live mode, other
networks, or a later change on Stripe's side, and Stripe still says Checkout resists automation.

## What the check proves

After each card the script reads the Checkout Session through the API and compares it with the workshop file:

| Card | Browser must see | Session must be |
|---|---|---|
| `4242...4242` success | redirect to our `/thanks/?session_id=`, heading "Thank you" | `complete`, `paid`, amount and currency from the file, our link id, our account id |
| `4000...0002` decline | "declined" on the checkout, no redirect | not complete, not paid |
| `4000...3155` 3-D Secure, COMPLETE | redirect to `/thanks/` | as success |
| `4000...3155` 3-D Secure, FAIL | no redirect | as decline |

The comparison is the pure function `checkSession` in `src/stripe/buy-check.ts`. Its unit tests fail on a wrong
amount, currency, account, link, and on unpaid when paid is expected. Against the real artifact, a content file with
a price of 70.00 made the run fail with `amount: expected 7000, got 6500`.

The buyer's browser preselected GBP 52.31 for a USD 65.00 price. Every paid session was still `usd` and `6500`.

## How to run it

1. Sync a scratch workshop so the real link keeps its places. Copy the workshop file to a folder, give the copy its
   own `slug` and `stripeLookupKey`, set `capacity` to 100, and run
   `npm run stripe:sync -- --workshops-dir <folder> --site-url http://localhost:47321 --apply`.
   The flag stays: without it the sync returns to `sandboxUrl` in `src/content/site.json`.
2. Build and serve the site on that port: `npm run build && npx astro preview --port 47321`.
3. Run `npm run stripe:buy -- --workshops-dir <folder> --runs 20 --out <folder>` with
   `STRIPE_SECRET_KEY` set from `pass stripe/workshop/sandbox-restricted` and `APP_ENV=development`.
4. Archive the scratch link, price and product with `active=false`. The sync cannot do it yet (same gap as 6.9).
   Record the calls.

The script is not part of `verify` and not in CI. It needs a sandbox key, and no key goes to CI (rule 4). It is
manual and sandbox only, like `stripe:verify`. The plan said "nightly"; nothing can run nightly without a key on a
host, so the proof is run by hand before each release and after any change to the checkout path.

## Limits

- Each success and 3-D Secure completion takes one place on the link. 20 runs take 40, so a link with 50 places
  cannot be used for it. That is why the run uses a scratch copy with capacity 100.
- The page selectors (`input[name=cardNumber]`, the submit button's test id, the 3-D Secure frame on
  `testmode-acs.stripe.com`) belong to Stripe and can change. A drift shows as a browser failure, never as a wrong
  session.
- The 3-D Secure test page ignores a click made before it has settled and gives no ready signal. The script clicks
  again every 2 seconds until the frame closes. Waiting for network idle was tried and timed out in 1 of 4.
- One machine, one network, desktop Chromium only. No phone-sized run.
- Stripe loads an invisible hCaptcha on the page. It did not interfere, and if it starts to, the fallback is a
  recorded manual run before each release plus the same API check. Do not work around it.
- The key used has Checkout Sessions write, wider than the read this check needs (`stripe.md` section 4).
- `PLAN.md` also asks that the real checkout page shows the same name, amount and currency as the fake. The script
  checks amount and currency on the session, not on the page text, and does not read the product name. That part
  is open.

## Where the link returns

The link's success URL is `<site url>/thanks/`. The site url is `--site-url`, else `sandboxUrl` in `src/content/site.json`
(the deployed preview), else the run fails. There is no localhost default. On 2026-12-13 the owner paid the sandbox
link on a phone and landed on localhost, because the old default made `stripe:verify` report "in sync" against it.
Now `stripe:verify` shows the `success_url` drift whenever the link does not return to the deployed site. `--live`
reads `url` from the same file and refuses `--site-url`.

## Payment matrix (task 6.14)

`npm run buy:matrix` drives every option the sandbox offers and writes `docs/evidence/6.14/matrix.md`, one row per case. Run on 2026-12-13: 25 PASS, 0 FAIL, 11 CANNOT, no money fault, and 0 scratch links left active. Two rows (`link-offered`, `discount-code-box`) come from a rerun after their drivers were fixed. The methods are in `payment-methods.md`.

Run it with `STRIPE_SECRET_KEY=$(pass stripe/workshop/sandbox-restricted) APP_ENV=development npm run buy:matrix` while `astro preview --port 47321` serves the built site. It makes scratch workshops through `stripe:sync` and deactivates every scratch link at the end, including any left by an earlier crashed run. `--only a,b` reruns single cases and merges them into the existing rows. It is manual and not a gate, like `stripe:buy`.

What the run showed:

- Failed and abandoned payments never raised the link's count. Closing the tab, pressing back and leaving a session idle for 60 seconds all left the count where it was.
- Paying once, reloading `/thanks/` and reopening the link left one paid session and a count of one.
- A sold-out link keeps showing the card form for about 10 seconds after the last place is paid. Then it shows the sold-out message. The page must not promise that a sold-out link closes at once.
- Cash App Pay is driven on Stripe's test pages (a "Simulate scan" step, then authorise or fail).
- The buy page offers cards (with Apple Pay and Google Pay) and Cash App Pay. Sync pins `payment_method_types` to those two from the workshop file, and `stripe:verify` flags drift. WeChat Pay is gone.
- Link is off. The owner chose this on 2026-12-20, and the sync turns it off. Pinning `payment_method_types` alone does not hide Link, because it is an account setting. The matrix row `link-not-offered` expects Link absent at Checkout.
- The code box is off. With the box off a prefilled code gives no discount (the total stayed 65.00), so the early bird cannot use a prefilled code. It becomes a second payment link in task 6.15, and the `early-bird` row is CANNOT until then.
- The waiver row passes as "not required". The owner dropped the checkbox on 2026-12-13.
- A buyer in the United Kingdom is offered GBP and Card only. Every session was still USD 65.00.

What it cannot do:

- Link (Onelink) sign-in rejects the test emails as invalid, so Link bank debit is not driven.
- Apple Pay and Samsung Pay need a real device wallet. `docs/evidence/6.14/phone-checklist.md` covers Apple Pay and Instagram's in-app browser.
- Google Pay, Klarna, Affirm and Afterpay are off on the account.
- The restricted key cannot refund (it lacks Charges and Refunds Write). The owner rehearses a refund in the Dashboard. Do not ask for a wider key.
- The real page has no buy link until task 3.1g lands. Rerun the matrix then.
