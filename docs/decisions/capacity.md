# Capacity: what Stripe's payment limit keeps

Run on 2026-12-13. Task 6.9. Sandbox account `acct_1UlmcvDGJ9tJxXeB`, restricted key `workshop-dev`, never printed.
Answers the unconfirmed items in `docs/decisions/stripe.md` section 1.
Labels: **measured** (seen in this run), **inferred**, **untested**.
Evidence is in `docs/evidence/6.9/`. The runner that drove the browsers is in `docs/evidence/6.9/runner/`.

## Result in one paragraph

In the sandbox the limit held. Three times, two buyers opened a checkout for the last place before either paid, both
pressed Pay within milliseconds of each other, and exactly one was charged. The other buyer was stopped at submit with
Stripe's message and was not charged. A buyer whose session was opened before the first payment and paid after it was
stopped the same way. `restrictions.completed_sessions.count` rose before the buyer reached the success page in all six
timed payments, so Stripe's count was never stale in this run. The `active` flag lagged the count. What is left
unproven is the race inside a few milliseconds, which Playwright cannot aim at, and live mode.

## How the links were made

Every test link came from `npm run stripe:sync -- --apply`, from a temporary workshop file with `capacity` 1 (cases) or
10 (timing) and its own `stripeLookupKey`. The files were deleted afterwards and are not in the pull request. Each
product, price and link was created by the sync calls recorded in its `applied` lines. No object was made by hand.

## Case A: two buyers, both sessions open before either pays (measured, 3 runs; raw output kept for 2)

Setup: link with `limit=1`, `count=0`, `active=true`. Two separate browser contexts open the link and fill a different
test card each (`4242 4242 4242 4242`, `5555 5555 5555 4444`). The state was read after both forms were filled and
still showed `count=0`, `active=true`. Then both Pay buttons were clicked in one `Promise.all`.

| Run | Link | Paid | Refused | Link afterwards |
| --- | --- | --- | --- | --- |
| 1 | `plink_1Um3BUDGJ9tJxXeBMR0vI5yR` | buyer 2 | buyer 1 | `count=1`, `active=false` |
| 2 | `plink_1Um3EIDGJ9tJxXeBg3QTHuUU` | buyer 1 | buyer 2 | `count=1`, `active=false` |
| 3 | `plink_1Um3JbDGJ9tJxXeBqteOgSWQ` | buyer 2 | buyer 1 | `count=1`, `active=false` |

- The paid buyer was sent to the success URL. Their session was `status=complete`, `payment_status=paid`,
  `amount_total=6500`, `currency=usd`.
- The refused buyer stayed on the checkout form, with the card still filled, and a banner read: "This link can no longer
  accept payments. Contact the seller for more information." Their session stayed `status=open`,
  `payment_status=unpaid`. Nothing was charged.
- The winner was not the buyer who clicked first in code (runs 1 and 3 went to buyer 2), so Stripe decides the order.
- Screenshot of the refused buyer, run 2: `case-a-concurrent-loser.png`. Runs 1 and 3 are in the call log only.
- Charges cannot be read with this key (403, as designed). "Charged" is taken from the session's `payment_status`.

## Case B: second payment starts after the first completes (measured, 1 run)

Link `plink_1Um3C4DGJ9tJxXeBFpTKSsE3`, `limit=1`. Buyer 2's session was opened and filled before buyer 1 paid.
Buyer 1 paid and reached the success page. Five seconds later buyer 2 pressed Pay.

- At the moment buyer 1 saw success the link read `count=1`, `active=true`. Five seconds later it read `count=1`,
  `active=false`. So `active` can lag `count` by up to five seconds. This lag was seen once and not timed.
- Buyer 2 got the same banner as case A and the session stayed `open`, `unpaid`. Nothing was charged.
- Screenshot: `case-b-stale-session-loser.png`.

## Case C: second buyer opens the link after the first completes (measured, 1 run)

Link `plink_1Um3C7DGJ9tJxXeB78zii60D`, `limit=1`. Buyer 1 paid. Five seconds later buyer 2 opened the same buy URL.
Buyer 2 saw only "Sorry, Cap experiment 6.9 b2 (sandbox test) is sold out." with no card form and no Pay button. Only
one session existed afterwards. Screenshot: `case-c-fresh-open-sold-out.png`.

## Timing: how long `count` takes to rise (measured, 6 payments)

Link `plink_1Um3CADGJ9tJxXeB9FdE4jCY`, `limit=10`, six payments one after another, a different card for each. The link
was read every second. "Buyer sees success" is the moment the browser starts loading the success URL. Negative means
the count had already risen.

| Payment | Click to success | First read showing the rise, relative to success | Read before it, relative to success |
| --- | --- | --- | --- |
| 1 | 2.68 s | -0.66 s | -1.67 s |
| 2 | 2.66 s | -0.66 s | -1.66 s |
| 3 | 2.82 s | -0.82 s | -1.82 s |
| 4 | 2.85 s | -0.85 s | -1.85 s |
| 5 | 2.84 s | -0.82 s | -1.82 s |
| 6 | 2.80 s | -0.79 s | -1.79 s |

- Delay after the buyer sees success: min, median and max are all zero. The rise happened 0.66 to 1.85 s **before** it.
- Each rise lies in the one second between the two reads shown, because polling is every second.
- Raw output: `timing-results.jsonl`. Screenshot of the success page the buyer sees: `timing-buyer-sees-success.png`
  (a stub page, since the site is not built).
- Explain the number: the request round trip to Stripe is a few hundred milliseconds, so the reads are not perfectly
  periodic. That error is smaller than the 0.66 s margin in every row.

## What the page, the endpoint and the refund policy must do

**The page**
- Say "limited places". Show no number until the availability endpoint (6.6) exists and returns one.
- Once it does, show "N places left" only from a read no older than the cache limit below. When the read is missing or
  too old, fall back to "limited places". Never show a count it does not know.
- Do not say "exactly N places". The limit held in 3 of 3 concurrent runs, but nobody tested it within a few
  milliseconds or in live mode.
- Say "Sold out" for a fresh read that is full, and for a fresh read where the link was closed by hand (owner decision,
  sheet Q37, 2026-12-13). Under either, follow with the hosts' Instagram links for the next workshop.
- Never say sold out from a stale page. The buy control stays a plain link (rule 1). A visitor on a stale page who
  presses it reaches Stripe's own sold-out text or the refusal banner, and is not charged.

**The availability endpoint (6.6, Cumbia)**
- Compute `soldOut` as `count >= limit` and `left` as `max(0, limit - count)`. Do not use `active` alone. It lagged
  `count` by up to five seconds and is also false when a link is closed by hand.
- When no link of ours is active, Stripe did not close one at its limit, and at least one inactive link of ours exists,
  answer `{kind: 'closed', readAt}`. The page reads it as sold out. This is safe because the buy control stays a plain
  link and Stripe's own page refuses a closed link, so a wrong "Sold out" never takes a payment or blocks a buyer. No
  link of ours at all stays `unknown`, and several active links stay `unknown`.
- Return the time of the Stripe read with the answer, and an unknown state, never zero, when the read fails.
- Stripe's count was not stale, so staleness is whatever the endpoint's own cache adds. Keep that cache at 30 seconds
  or less. This is a recommendation, not a measured limit.
- Expect `limit` to change when the sync replaces a link, because it carries `capacity - sold` (see `stripe.md`, task 6.3).

**The refund policy**
- Because Stripe stopped the second buyer before any charge, the policy needs no case for "paid and then told sold out".
- Keep one line for the untested millisecond race: if more payments are ever received than places exist, the latest
  payments are refunded in full. Detect it by counting sessions with `status=complete` on the link and comparing
  with `limit`.
- Whether a refund lowers `count` was not tested. Assume it does not, so a refunded place is not resold through the
  same link. Reopening it means a sync that creates a new link.

## Other things seen

- **Stripe did not block Playwright in the sandbox.** Headless Chromium filled and paid on `buy.stripe.com` 11 times
  with no captcha or challenge. This narrows the unconfirmed item in `stripe.md` section 5. It is sandbox only, 11
  payments, and says nothing about live mode or a later change. Task 6.8 still decides what depends on it.
- **The checkout can show a converted price.** The refused buyer's form showed a currency choice, £52.31 or $65.00,
  with £ selected, for a $65.00 price. The paid sessions were `currency=usd` with no conversion recorded. This is
  Stripe's currency choice for the buyer's country. The owner decides whether to leave it on. If it stays, the page
  must not promise that the buyer is charged exactly the price shown.

## Gaps and clean-up

- The sync cannot archive objects whose workshop file is gone. Six products and six prices were archived by hand
  with `active=false` calls, and one link (the timing link, still active). The other five links had closed
  themselves at their limit (`active=false`). Every call is in `docs/evidence/6.9/archive-calls.txt`. This is a gap
  against rule 3. Each call is a sandbox write with the restricted key.
- Per-case console output is in `docs/evidence/6.9/case-results.jsonl`. Run 1 of case A was a first attempt whose
  output was not saved. Its result comes from the session list and one screenshot, which was later deleted.
- After clean-up, `npm run stripe:sync` plans "no changes" and 0 write calls.
- Not tested: a buyer who is mid 3-D Secure when the last place goes, live mode, the effect of a refund on `count`,
  the timing of the `active` flip.
