---
summary: Covers the two-price buy journey on `/` in an offline build: one plain link per price, the cut-off, and one pool of places across both links.
---

# Two-price buy

The page states both prices and the deadline, and the buy control is a plain `<a href>` to the early link until the deadline and to the standard link after it. Sources: `src/pages/index.astro`, `src/lib/workshop-block.ts`, `src/payments/offline.ts`, `src/payments/fake-checkout/`, `src/availability/read.ts`.

## Sub-features

- `price-sentence` `[data-testid=workshop-early-bird]` reads `Early-bird price <early> until <deadline>, then <standard>.` with the currency code. It is there before and after the deadline and says the same.
- `buy-link-tier` `[data-testid=buy-link]` is `/offline/checkout/<slug>?tier=early` when the page was built at or before the deadline second and `?tier=standard` one second later. No script sets it.
- `checkout-tier` `[data-testid=tier]` reads `(early price)` or `(standard price)` and `[data-testid=amount]` is that link's price. An address with no `tier` is the standard link.
- `early-ended` after the cut-off job has run, the early link shows `data-screen=sold-out` with `This early-bird link is closed. See the workshop page for the current price and places.` and no button, also for a buyer who opened it earlier.
- `one-pool` the places line and `/offline/availability/<slug>` count sales on both links against the capacity. Two links never sell more than the capacity.
- `control` `POST /offline/checkout-control` also takes `{action:'sell',places,tier}` (tier `early` by default) and `{action:'sync'}` (the cut-off job at the fake clock). `GET` returns `{places:{capacity,sold,left}, links:{early,standard}, sessions, charges, now}`.

## How to get to it (user POV)

- A visitor reads the two prices, presses `Buy a ticket` and pays the price of the link the page showed. After the deadline the page built then links the standard price. A visitor with a saved early address after the deadline is stopped with the message above.

## Driving it with Playwright

Preconditions:

- A preview is running from `SKILL.md`, Launch, built with `OFFLINE=true`.

- **Specs.** `npx playwright test tests/e2e/buy-flow.spec.ts tests/e2e/offline-checkout.spec.ts tests/e2e/workshop-block.spec.ts --project=offline-desktop --project=phone-iphone-17 --workers=2`. Exit 0.
- **Build specs.** `npx vitest run tests/unit/buy-link-build.test.ts` builds the page at the last early second and one second later and reads the link and the sentence from the HTML.
- **Journey.** From `/` pay the early link (50.00). Set the clock to the deadline and run the job: the early link still pays. One second later and after the job: the early link is refused with the message and the standard link pays 65.00. Leave two places and send three buyers, two on the early link and one on the standard link: two pay, one is refused, `places.sold` equals the capacity.

## Gotchas

- Between the deadline and the next run of the job the early link still sells at the early price. The unit test `still takes the early price until the job has run` names it.
- When one place is left the sync gives it to the standard link only, so the early link the page shows is already closed (see the 6.15 slice B report).
