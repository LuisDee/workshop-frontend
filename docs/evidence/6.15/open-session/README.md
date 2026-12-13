# 6.15 evidence: an open checkout session after the link is deactivated

Question: a buyer opened a checkout on the early Payment Link and filled the card, then the sync deactivated that link
(deadline passed, `active=false`). Can the buyer still pay? Run on 2026-12-13 against sandbox account
`acct_1UlmcvDGJ9tJxXeB`, real hosted Stripe Checkout, headless Chromium, test card 4242 4242 4242 4242 / 12/30 / 123.
Driver: `scripts/open-session-proof.mjs`, three throwaway workshop files made through `scripts/stripe-sync.mjs
--workshops-dir`, deadline 200 s after the start of the run. Logs pass through the key mask. Files: `results.jsonl`,
`logs/run.txt`, `logs/sync-*.txt`, `screens/` (700 px wide, read as page text, not viewed).

## Result: PASS (no oversell). An open session cannot pay after the link is deactivated.

Stripe answers the pay press with HTTP 400, error code `plink_no_longer_accepts_payments`, message "This link can no
longer accept payments. Contact the seller for more information." The same words show in the checkout page under the
card form. Three of three open sessions behaved the same. Pay was pressed after all three syncs had run and a 6 s pause; the link
read `active: false` right after its sync and again six seconds later.

| Case | Setup | Open early session (amount 5000) | After pressing pay |
| --- | --- | --- | --- |
| 1, run 1 (`r1`) | capacity 4, early limit 3, standard 1 | `cs_test_a0cgp6udoiUYWg4PjPrS8JTMrRqKzV0BghOH7LvMhlN0ITH2zaVEaK0CTH` | HTTP 400 `plink_no_longer_accepts_payments`; session stays `open` / `unpaid`; early link count 0 |
| 1, run 2 (`r2`) | same | `cs_test_a0rV3NW1BHIsLDmRCGMiJev1Mg7cFKREbJ4eJYDNnsxmOwVpz7OrQySxDb` | same; count 0 |
| 2 (`c2`) | capacity 2, one standard sale done (`cs_test_a0i2pn54YLrPsCgc2nvHR558HcIqaDxLPiaL0foYN7B6A1EeV0OZkYTfvv`, 6500), early limit 1 | `cs_test_a0gFSiCpOIwbnulnW3YfXS2Ji5YnxLkbQrxRB1jz9LDp4EvdaiP16ppB8d` | same; count 0 |

Case 2 after the sync: early link inactive, standard link raised from limit 1 to 2 with count 1. After the early
session failed to pay, a standard buyer paid 65.00 (`cs_test_a01du0H9Mr9eXiponRJGqSfUgBGsRRo0AR14eNBJxrYdgeqGkPLIaniOsy`,
complete / paid, 6500). Paid sessions: early 0, standard 2, total 2 of capacity 2. Never 3.

The session ids in `results.jsonl` read "undefined" because the script took the id from a request seen before the
pay press; the ids above were read afterwards by listing the sessions of the run through the API (read only), and the
verdict column there says CANNOT for that reason alone. The 400 body is recorded in each row's `confirm calls`.

## What this does and does not settle

- Settled: Stripe checks the link's state at the moment of the pay press (confirm call), not when the session opened.
  A session opened before deactivation cannot complete after it, in 3 of 3 tries, with the sync's own deactivation.
- Not settled: the instant of the press itself. A press that reaches Stripe before the deactivation write lands is
  an ordinary sale before the sync (the second read in `sync` sees it or the count limit catches it). The earlier
  note that `active` lagged `count` by up to five seconds (`capacity.md`) concerned a link closing by its limit, not
  the update call; here the deactivation was effective at the press, seconds after the write returned.
  I did not try to press inside that gap.

## Calls outside the sync script (sandbox only)

Same as the earlier proof: at the end the driver set `active=false` directly on every still-active throwaway link,
price and product (`logs/run.txt`, last line; `cleanup archived: ...`). The early links were archived by the sync.
Throwaway objects: workshops `eb615os-r1`, `-r2`, `-c2` (+ run id). `run1-unresolved/` is the first run of the same
script, which could not read the session id or the error text; the second run above supersedes it (same outcome:
early link count 0, standard buyer paid, total 2 of 2).
