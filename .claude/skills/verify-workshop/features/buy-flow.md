# Buy flow, offline

The buy link and the places line on `/` in an offline build, and every state of the journey from the link to the thanks page. Sources: `src/pages/index.astro`, `src/availability/client.ts`, `src/lib/availability-line.ts`, `src/payments/fake-checkout/routes/availability.ts`.

## Sub-features

- `buy-link` `[data-testid=buy-link]` is a server-rendered `<a href>` to `/offline/checkout/<slug>`. A script never changes, hides or disables it.
- `places-line` `[data-testid=availability]` starts as `Limited places` with `data-state=limited`. A script replaces the text from `/offline/availability/<slug>`.
- `places-count` `N places left` (`1 place left` for one) only from a known read no older than 30 seconds.
- `places-sold-out` `Sold out` only from a fresh known read with the count at the limit.
- `places-limited` `Limited places` for every other case: failed, unknown, garbage or stale read, and JavaScript off.

## How to get to it (user POV)

- A visitor opens `/`, reads the line, presses `Buy a ticket` and lands on the fake checkout. After paying they land on the thanks address.

## Driving it with Playwright

Preconditions:

- A preview is running from `SKILL.md`, Launch, built with `OFFLINE=true`.

- **Spec.** Run `npx playwright test tests/e2e/buy-flow.spec.ts --workers=2`. It runs on `offline-desktop` and `phone-iphone-17` only. Exit 0.
- **Journey.** From `/` press the buy link and pay, decline, back out and expire. Sell `capacity - 1`: the line reads `1 place left`. Pay the last place: the line is not a count and the link still reaches the sold out screen. Two buyers at the last place: one reaches thanks, the other sees the sold out screen. With JavaScript off, or the availability address answering 500, aborting, answering garbage or never answering, the link reaches checkout and the line reads `Limited places`. With a fake clock, a count shows, and 31 seconds later the line reads `Limited places`.

Evidence: `evidence/6.7/drive.json` and four small screenshots.

## Gotchas

- `evidence/6.7/drive.json` has `ok:false` for its console check only. The 404 on desktop is a resource of the thanks page, and WebKit refuses the inline style of the checkout page under its CSP. Both come from earlier tasks. Every other step passed.
- After the last place sells, the real endpoint answers unknown while Stripe's `active` flag lags `count` (up to 5 seconds, `docs/decisions/capacity.md`). The line then reads `Limited places`, never a wrong claim.
- Never Read a full-size screenshot. Ask a subagent to describe a copy scaled to 1000 px.
