# Feature: buy flow, offline

Source: `src/pages/index.astro`, `src/availability/client.ts`, `src/lib/availability-line.ts`, `src/payments/fake-checkout/routes/availability.ts`. Only offline builds link the buy control to the fake checkout and serve `/offline/availability/<slug>`.

## What it shows

- `[data-testid=buy-link]` is a server-rendered `<a href>`. Offline it points to `/offline/checkout/<slug>`. A script never changes it.
- `[data-testid=availability]` starts as `Limited places` with `data-state=limited`. A script replaces the text from the availability address.
- Text: `N places left` (or `1 place left`) from a known read no older than 30 seconds, `Sold out` from a fresh known read with count at the limit, `Limited places` for everything else (failed, unknown or stale read).
- The script refetches when the tab becomes visible and reverts to `Limited places` 30 seconds after a read.

## Selectors

- `[data-testid=buy-link]`, `[data-testid=availability]`
- Checkout selectors are in `offline-checkout.md`.

## Check

- Start at `/`, press the buy link, pay: the visitor lands on the thanks address and the control shows one charge.
- Same start for declined, cancelled (Back link returns to `/`) and expired.
- Sell `capacity - 1` through the control: the line reads `1 place left`. Pay the last place, reload `/`: the line is not a count, and the link still reaches the sold out screen.
- Two buyers at the last place: one reaches thanks, the other sees the sold out screen, one charge.
- JavaScript off, availability answering 500, aborting, garbage or never answering: the link reaches checkout and the line reads `Limited places`.
- Fake clock: a known read shows the count, 31 seconds later it reads `Limited places`.
- No console errors, no request to any origin other than the preview server.
- Evidence under `evidence/6.7/`: `drive.json` and one small screenshot per state.
