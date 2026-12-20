---
summary: Covers a cancelled, sold-out, past or started workshop on `/`: no buy link, the state in words, availability answers closed, and no Stripe link left open.
---

# Sale states

A workshop that cannot take money shows no buy control. `saleStateOf` in `src/lib/sale-state.ts` is the one model. The sync (`desiredFrom`), the page (`src/pages/index.astro`) and the availability endpoint (`src/availability/handler.ts`) all read it. Draft stays on sale on purpose, because the real content file is a draft; a draft whose start has passed is over.

## Sub-features

- `sale-no-buy-link` with status `cancelled`, `sold-out` or `past`, or with the start instant passed, `/` has no `buy-link`, no `buy-link-ticket` and no `availability` element. The page does not ask Stripe for a link.
- `sale-sold-out-follow` with status `sold-out`, the `sold-out-follow` line (follow the hosts on Instagram) is visible without JavaScript. With `cancelled`, `past` or a started workshop it stays hidden.
- `sale-state-words` the hero button label and note read `Cancelled` and `This workshop is cancelled`, `Sold out` and the follow line, or `Sales closed` and `Ticket sales have closed` (`tests/unit/sale-view.test.ts`). The page never reads `Limited places` or a count.
- `sale-endpoint-closed` `/api/availability/<slug>` answers `{"kind":"closed","readAt":...}` without reading Stripe, cached 30 seconds.
- `sale-links-closed` `npm run stripe:sync -- --apply` closes both links and prints `not on sale: every buy link is closed`. A second run plans nothing.
- `sale-selling-unchanged` with status `on-sale` before the start, and with `draft`, `Buy now` in the hero and the ticket card, and the link to Stripe, are present as before. A `draft` workshop shows the same live Buy now as `on-sale`; no sale state produces the comp's `On sale soon` look (open decision for the owner).

## How to get to it (user POV)

- A visitor opens `/` after the owner sets `status: cancelled` or `sold-out`, or after the start time, and finds no way to pay.

## Driving it with Playwright

Preconditions:

- A preview built from a copy of the content file with `status: cancelled`, then again with `status: sold-out`, and once with `OFFLINE=true` and the start in the past.

- **Unit.** Run `npx vitest run tests/unit/sale-state-closes-payment.test.ts`.
- **Journey.** Open `/` in desktop Chromium and in WebKit with `devices['iPhone 17']`, JavaScript on and off. Each state shows the wording above, no anchor to `buy.stripe.com`, and no horizontal overflow. Then `curl` the availability address and read `kind`. Save `evidence/sale-states-drive.json` and one screenshot per engine.

Evidence: not yet driven in a browser. The unit run is in the task 6.18 report.

## Gotchas

- The page is built at one time. `now` is the build time, so a start that passes after the build leaves the buy link in the HTML until the next build. The endpoint and the sync use the clock at request time and close the sale; the canary goes red on a page that still carries the link.
