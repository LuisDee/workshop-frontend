# 6.15 evidence: early bird as a second payment link

Run on 2026-12-13 against sandbox account `acct_1UlmcvDGJ9tJxXeB`. The key came from the environment and is never printed;
`logs/` and `results.jsonl` pass through `scrubKeys`. Headless Chromium, a new browser context per buyer, real hosted
Stripe Checkout, test card 4242.

Driver: `scripts/early-bird-proof.mjs` (run it with `env STRIPE_SECRET_KEY=... APP_ENV=development node scripts/early-bird-proof.mjs`).
It answers the payment links' thanks redirect on `localhost:47388` itself. Per-case rows are in `results.jsonl`
(machine readable, every row has the Stripe state it read). Each `stripe:sync` and `stripe:verify` output is in `logs/`.

Three throwaway workshop files, made only through `scripts/stripe-sync.mjs --workshops-dir`:

| Workshop | Capacity | Early deadline | Used for |
| --- | --- | --- | --- |
| A | 50 | 9 minutes after the start of the run (13:29:40 Los Angeles on the run's clock) | before and after the cut-off |
| B | 3 | 7 days ahead | shared pool, lower before raise, two buyers at once |
| D | 2 | 7 days ahead | the last place goes to the early link |

## Results of the last run (all PASS)

| Case | What | Verdict | Measured |
| --- | --- | --- | --- |
| A0 | first sync makes two links from one pool of 50 | PASS | exit 0; early limit 49, standard limit 1 |
| A0b | verify is in sync after the first sync | PASS | exit 0 |
| A1 | the early link pays 50.00 before the cut-off | PASS | session cs_test_a0Cd7WOF7M79lO6NuWFquwwkxsckhsJvuzr3F7NhH3gajXz34oibolsFQx complete/paid amount_total 5000; page showed "not read" |
| A2 | the standard link pays 65.00 before the cut-off | PASS | session cs_test_a0h9xyDSkUISwDflxPG5siSOb0jMP0cXPyrvPM8SESIT3um57nf33559ew complete/paid amount_total 6500; page showed "not read" |
| A2b | state after one sale on each link | PASS | early count 1 limit 49 active true; standard count 1 limit 1 active false |
| A3 | Stripe accepts a limit equal to the count | PASS | accepted: limit 1, count 1, active false |
| A4 | after sales the sync restores both limits to count plus share | PASS | early limit 48 count 1 active true; standard limit 2 count 1 active true (expected 48 and 2, pool 50 minus 2 sold = 48 left, standard share 1) |
| B0 | capacity 3 starts as early limit 2 and standard limit 1 | PASS | early limit 2, standard limit 1 |
| B1 | the standard link sells its one place at 65.00 | PASS | session cs_test_a0aCJI98tcV8ZG0uMgEp0ifuNBIbOxrqZnVYmSbOpsEcB1b6u7ASxdY8Qb amount_total 6500 |
| B1b | state after the standard sale | PASS | standard count 1 limit 1 active false; early count 0 limit 2 active true |
| B2 | the sync lowers the early limit before it raises the standard limit | PASS | plan order: early update at line 1, standard update at line 2; result early limit 1, standard limit 2 active true (one place sold, 2 left: 1 each) |
| B3 | two buyers take the last two places at the same moment, one per link | PASS | early buyer session cs_test_a0kCHGl57CIISP9aQZbtD8bMu95D39xpRORDrZORtshVwVVu7KXp0QXsAF 5000; standard buyer session cs_test_a0mSEAB471nwghetJ7zOp8QHHvJM92Lp1qu4sLs5VoOxGOwBAQ0RLTNXHP 6500; completed paid sessions across both links: 3 of capacity 3 |
| B4 | once 3 are sold neither link takes a fourth buyer | PASS | early page: "This early-bird link is closed. See the workshop page for the current price and places." (pay form false); standard page: "Sorry, Beginner Heels Workshop is sold out." (pay form false) |
| B5 | total completed never exceeds capacity 3 | PASS | counts early 1 standard 2, sum 3; active early false, active standard false |
| B6 | verify is in sync for the sold-out workshop | PASS | exit 0 |
| D0 | capacity 2 starts as one place on each link | PASS | early limit 1, standard limit 1 |
| D1 | the standard link sells one place at 65.00 | PASS | session cs_test_a0UDQZ6LyinJ0CKhXCsHTHKuwgtUkRKIUamQwk3tvjYyLn8xo6yn08CZ5T amount_total 6500 |
| D2 | with one place left the early link holds it and the standard link is shut | PASS | early active true limit 1; standard active false limit 1 count 1 |
| D2b | what the shut standard link shows while the last place is early | PASS | page text: "Sorry, Beginner Heels Workshop is sold out." |
| D3 | the last place sells at the early price, 50.00 | PASS | session cs_test_a02cbuQiXbIcrueRpYPm386F83aAQ0D79rPijrX7QLNmwmigdUefKeL4kd amount_total 5000 |
| D3c | a third buyer right after the last sale does not get a place | PASS | third buyer not completed (page.waitForURL: Timeout 30000ms exceeded.); paid sessions on both links: 2 of capacity 2 |
| D3b | Stripe closes a link when its count reaches its limit | PASS | closed when read right after the sale |
| D4 | after two sales neither link takes a third buyer, total 2 of 2 | PASS | counts early 1 standard 1; early page: "This early-bird link is closed. See the workshop page for the current price and places." |
| D5 | verify is in sync for the full workshop | PASS | exit 0 |
| C0 | the saved early address after the deadline but before any sync | PASS | the early link still opens a pay form: true. This is the window the job closes. Page: "Steph Smith Workshop Page sandbox Sandbox Details Beginner Heels Workshop Choose currency £40.25 $50.00 1 USD = 0.8050 G" |
| C1 | the sync after the cut-off deactivates the early link and its price | PASS | early link active false, early price active false |
| C2 | the standard link takes the whole remaining pool after the cut-off | PASS | standard count 1 limit 49 (expected count + 48 = 49) |
| C3 | the saved early address refuses a buyer after the cut-off | PASS | HTTP 200, pay form present false |
| C4 | the dead early page shows the custom inactive_message | PASS | page text: "This early-bird link is closed. See the workshop page for the current price and places."; link inactive_message: "This early-bird link is closed. See the workshop page for the current price and places." |
| C5 | the standard link still opens a pay form after the cut-off | PASS | pay form true |
| C6 | the standard link pays 65.00 after the cut-off | PASS | session cs_test_a0fjRCgbrOimQxIVS17qgpUxPvToJfSkYxd4NGpCJIjQZCmxtukZJ8Y1jj amount_total 6500 |
| C7 | verify is in sync after the cut-off | PASS | exit 0 |
| C8 | a second sync after the cut-off writes nothing | PASS | write calls: 0 |

Screenshots are 700 px wide in `screens/`: `a1-early-paid`, `a2-standard-paid`, `b1-standard-1`, `b2-early-last`,
`b3-standard-last`, `b4-early-full`, `b5-standard-full`, `c0-early-before-sync`, `c1-early-after-cutoff`,
`c2-standard-after-cutoff`, `c3-standard-late-paid`, `d1-standard-first`, `d2-standard-shut`, `d3-early-last`, `d4-early-full`.
They were read as page text, not viewed.

## What the run settled

1. **The early link pays 50.00 before the cut-off and the standard link pays 65.00** (A1, A2, B3, C6). Amounts are the
   `amount_total` of the completed session. `allow_promotion_codes` is false and the page had no code box.
2. **Stripe has no expiry on a link, so the window exists** (C0). After the deadline and before any sync, the early
   address still opens a payable page at $50.00. The job closes this window. Measured size: until the next successful run.
3. **After the sync the early link is dead and its message shows** (C1, C3, C4). Stripe answers HTTP 200 with no pay
   form, and the page text is the link's own `inactive_message`. Confirmed: a deactivated Payment Link shows the custom
   `inactive_message`. The same page shows for a link closed because it is full (B4, D4), so the message must be true for both.
   The standard link, when it is closed, shows its own message "Sorry, ... is sold out." (D2b).
4. **After the cut-off the standard link takes the whole remaining pool** (C2): limit = count + 48 on a pool of 50 with 2 sold.
5. **The shared pool holds** (B3, B5, D4). Capacity 3: one standard sale, a sync that lowered the early limit 2 to 1 first
   and raised the standard limit 1 to 2 second (the dry run in `logs/sync-b-2-dry-run.txt` lists them in that order), then two
   buyers on the two links at the same moment. Three paid sessions, counts 1 and 2, never 4.
6. **The last place goes to the early link before the cut-off** (D2, D3): capacity 2, after one standard sale the
   standard link stays shut and the early link holds the last place and sold it at 50.00. A third buyer straight after
   the last sale did not complete (D3c).
7. **Stripe accepts a limit equal to the count** (A3). It answers 200 and closes the link in the same call (`active`
   false). So lowering a link to exactly what it sold is safe and ends its sales.
8. **Stripe closes a link when the count reaches the limit** (A2b, B1b, D3b), and the sync reopens it when it has a share
   again (A4: early 48, standard 2, both active).
9. **`stripe:verify` is in sync** for each throwaway workshop after every sync (A0b, B6, C7, D5). A second sync after the
   cut-off writes nothing (C8).

## Timing lag, seen twice and not in the last run

`logs/run2-limit-lag.txt` is an earlier run of the same script. Twice the link read `active: true` with count equal to
limit, right after the last sale, and a fresh page still showed a pay form: case B4 (early link, count 1 of limit 1) and
D4. In that run B4 and D4 were recorded FAIL, with no payment taken. In run 1 and in the last run the same link read
`active: false` at once. So Stripe flips `active` after a delay that is sometimes longer than the redirect to the thanks
page. Whether the limit itself is enforced during that delay is only shown for D3c (the third buyer's payment never
completed, 30 s, last run). The 6.9 evidence covers the last place with two buyers on one link.

## Calls outside the sync script (rule 3 gaps, sandbox only)

- A3: one `POST /v1/payment_links/<early link of A>` with `restrictions[completed_sessions][limit]=1` (the count).
  The next sync restored the limit to 48 (A4).
- Cleanup: `active=false` on every throwaway link, price and product (`logs/run.txt`, last line). The sync has no way to
  archive the objects of a workshop whose file is gone, the same gap as 6.11. The cut-off itself, the early link and
  its price on workshop A, was archived by the sync (C1).

## The real workshop file is not in sync in the sandbox (not changed)

`logs/real-workshop-dry-run-and-verify.txt`: `npm run stripe:verify` on `src/content/workshops/` reports 6 drifts. The
sandbox still holds the old single link of the promo-code design (46 of 50 completed, promo code `EARLY20270123`
active, a thanks redirect to a deployed sandbox site). Applying the sync would create the early price and link, switch
the promo code off and move that redirect to `localhost:4321`. I did not apply it: it changes a live sandbox page
other work may use. Run `npm run stripe:sync -- --apply --site-url <the deployed site>` when the sandbox is free.

## Earlier runs

`results-run1.jsonl` and `logs/run1.txt` are the first run, with the old inactive message, the old share rule
(`min(1, left)`) and no case D. All its cases passed.
