# Run every feature on the test site

One command drives the test site the way a buyer and an organiser would, and writes down what it saw. It makes real test payments with Stripe's fake card, so run it only against the test site, never the real one.

## What it does

It runs nine steps in order. Each step is one row in the result.

1. Home page at 402px wide on an iPhone 17 (WebKit) and 1440px wide on desktop (Chromium): the title, the intro panel, the venue, no email address on the page, the videos muted.
2. Buy: the button's link, the card 4242 4242 4242 4242, a name, an email that ends `@resend.dev`, the Instagram field, and the waiver tick when the workshop file asks for one. Link (Stripe's quick-pay) must not be offered: no express button and no `link_instant_debit` item, and the card option must have loaded, the same check as `npm run buy-matrix`.
3. Thanks page: title, date, time and venue match the workshop file.
4. Record: the payment row arrives in the record through the real Stripe webhook, with a booking number.
5. Email: Resend shows the confirmation delivered, and the notice to the organisers sent. The confirmation outbox row for this run's session, read from D1 through the select-only reader, has a `sent` event in `email_log`.
6. Free test booking on the hidden test link, with the 100% code. Total is $0.00, the row is a test booking, places taken do not move, and the organiser notice says it is a test. The workshop file has the test booking off since 2026-12-28, so this row fails with "the test link is not active" until you turn `testBooking` on in a local copy and sync the sandbox.
7. Refund the paid test payment from step 2. The refund row arrives and places taken drops by one.
8. Places: the page shows no count of places left, and the availability answer must be `known` (an `unknown` answer fails the row) and its count equals the attendees the record holds in any state, refunded included (Stripe's count does not drop on a refund). The places taken the record derives are lower than before the step 7 refund, and the door list shows the refunded buyer as refunded.
9. Door list page locked, and the list derived from the record holds this run's buyer. `/admin` answers 302 to the Access login when you are not signed in (the page itself is not rendered by the run). The door list the run builds from the record, with the same code the page uses, has the row for this run's buyer (the step 2 email) holds the name, the email and the Instagram handle. The step fails, naming what it saw, when that row is absent.

Only one price is on sale at a time. Step 2 buys at whichever price the dates give today and says which link the button chose and why.

## Before you run it

Put these in your shell or in `.env` (never commit them). The run reads names only; it never prints a value.

| Name | What it is |
| --- | --- |
| `STRIPE_SECRET_KEY` | A test key (`sk_test_` or `rk_test_`) of the sandbox account. A live key is refused. A restricted key needs the Account read permission (`GET /v1/account`) and the Charges and Refunds write permission (step 7 refunds the test payment; without it the row fails with "the key cannot refund"). |
| `RESEND_API_KEY` | A Resend key that can read sent mail. |
| `CLOUDFLARE_API_TOKEN` | Token with only the D1 Read permission. |
| `CLOUDFLARE_ACCOUNT_ID` | The Cloudflare account. |
| `ATTENDEES_DATABASE_ID` | The D1 database of the record. |
| `SANDBOX_TEST_LINK_ID` | The id of the hidden test payment link (`plink_...`). Take it from the Stripe Dashboard under Payment Links, or from the sync output. Or pass `--test-link <id>`. |

Before any browser opens or anything is written, the run reads the account the key belongs to and compares it with the sandbox account the project pins (`SANDBOX_ACCOUNT_ID` in `src/env/guard.ts`). A key from another account, or a restricted key that cannot read its account, is refused with a plain line. `APP_ENV=production` is refused too. `--dry` makes no call, so it skips the account check.

The 100% code is read from Stripe while the run goes. It is never written to the result files or the log, and the code on the Stripe page is masked in the screenshot.

## The command

```
npm run -s sandbox:run -- --site https://sandbox-workshop-frontend.luisdeburnaybastos.workers.dev --out ~/sandbox-run-1
```

- `--site` must be the test site above, or `http://localhost` / `http://127.0.0.1` for a local preview. Anything else is refused before any request.
- `--out` is the folder for the results. It is made if it does not exist.
- `--test-link <id>` gives the hidden test link id instead of the env name.
- `--dry` prints the nine steps and the env names, and makes no network call.

The run takes several minutes: it waits for the webhook, the record and the emails.

## Reading the result

The folder holds:

- `summary.md`: one table. A row says PASS or FAIL, what the run saw, and the evidence (screenshot file or Stripe id). The line `Result:` at the top is the verdict.
- `results.json`: the same rows for a program.
- `shots/`: screenshots (home on both widths, checkout, thanks page, free checkout). The buyer's email and name fields are masked in the checkout shots; the thanks page shows no email.
- `emails/confirmation.html`: the confirmation email as Resend stored it, when Resend gives it.

The command ends with a non-zero exit code when any row fails. When the run itself stops (a browser will not launch, say), both files are still written, with one failing `run` row that says why.

## What a failed row means

The row's "saw" line says why. Common causes:

- `cannot run: NAME not set`: that env name is missing. Nothing was skipped silently; fill it in and run again.
- No payment row after two minutes: the webhook did not reach the site, or Stripe sent it to the wrong address.
- `Link is offered`: the payment method setting drifted. Run `npm run stripe:sync`.
- `no Resend message`: the confirmation or the notice did not go out. Check that email sending is switched on for the test site.
- A places-left count on the page: the page must never show one. This is a bug to fix.

A failed run leaves test payments in the test account. They are fake money. The refund in step 7 refunds the paid one.

## Known limits

- The title check compares the page title with the workshop title in the content file, then `|`. It does not hold a typed copy of the whole title.
- The free booking email ends in `+no_cost_orders@resend.dev` because Stripe only takes a sandbox total to zero for such an address. If Stripe changes that rule, step 6 will fail at the total and say so.
- The real run has not been driven from this branch; it needs the keys above. The unit tests cover the plan, the refusals and the output with fakes only.
