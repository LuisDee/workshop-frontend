---
summary: Covers the fake checkout at `/offline/checkout/<slug>`, with pay, declined, expired, sold out, back and the control.
---

# Offline checkout

The fake Payment Link checkout a buyer reaches from the buy link when the page is built with `OFFLINE=true`. Source: `src/payments/fake-checkout/`. Routes: `/offline/checkout/<slug>?tier=early|standard` and `/offline/checkout-control`. An OFFLINE=false build contains none of it.

## Sub-features

- `checkout-pay` `main[data-screen=pay]` has one `h1` with the workshop title, `[data-testid=amount]`, `[data-testid=tier]` and a `Pay <amount>` button. Paying redirects to the link's redirect URL with the session id.
- `checkout-declined` `data-screen=declined` adds `[role=alert]` with the declined message and keeps the form.
- `checkout-expired` `data-screen=expired` has the `h1` `Session expired` and no button.
- `checkout-sold-out` `data-screen=sold-out` has the link's inactive message `<title> is sold out.` and no button.
- `checkout-back` `[data-testid=back]` goes to the same-origin Referer or `/`.
- `checkout-control` `GET /offline/checkout-control` returns `{places, links, sessions, charges, now}`. `POST` takes `{action:'reset'}`, `{action:'reset',earlyPlaces:2}` for a fresh two-place early allocation, `{action:'sell',places,tier}`, `{action:'setNow',epoch}` or `{action:'sync'}`. Reset changes the checkout world. Use the fixture build in `two-price-buy.md` for capped wording too. A bulk sale over a link limit returns 409.

## How to get to it (user POV)

- A visitor presses the buy link on `/` in an offline build. The cookie `offline_checkout_path` picks `success` (default), `decline` or `expired`. Any other value gives 400.

## Driving it with Playwright

Preconditions:

- A preview is running from `SKILL.md`, Launch, built with `OFFLINE=true`.

- **Spec.** Run `npx playwright test tests/e2e/offline-checkout.spec.ts --project=offline-desktop --project=phone-iphone-17 --workers=2`. Exit 0.
- **Journey.** Success, decline, cancel, expired, sold out (leave one early place, pay once, the next payer is refused) and the two prices (`two-price-buy.md`). Evidence under `evidence/6.2/`: `drive.json` and one screenshot per screen.

Evidence: `evidence/6.2/drive.json`.

Re-driven 2026-12-13 (task 7.8) on a local build of `main` (`f9f5250`), Node 22.23.4, `OFFLINE=true`: `npm run test:e2e -- tests/e2e/offline-checkout.spec.ts --project=offline-desktop --workers=2` exit 0, 10 passed, and `phone-iphone-17` exit 0, 10 passed. Table: `docs/evidence/7.8/README.md`.

## Gotchas

- Wait for the redirect before reading the control state.
- Never Read a full-size screenshot. Ask a subagent to describe a copy scaled to 1000 px.
