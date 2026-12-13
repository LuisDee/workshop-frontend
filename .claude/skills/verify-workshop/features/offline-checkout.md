# Feature: offline checkout

Source: `src/payments/fake-checkout/`. Routes: `/offline/checkout/<slug>` and `/offline/checkout-control`. Only built when `OFFLINE=true`.

## What it shows

- One `h1`: the workshop title (pay and declined), `Sold out` or `Session expired`.
- `main[data-screen]` is `pay`, `declined`, `sold-out` or `expired`.
- Pay and declined: `[data-testid=amount]` and `[data-testid=tier]`, a form with one `Pay <amount>` button.
- Declined adds `[role=alert]` with the declined message.
- A `Back` link, `[data-testid=back]`, to the same-origin Referer or `/`.
- The path comes from the cookie `offline_checkout_path`: `success` (default), `decline`, `expired`. Any other value gives 400.
- `GET /offline/checkout-control` returns `{places, sessions, charges, now}`. `POST` takes `{action:'reset'}`, `{action:'sell',places}` or `{action:'setNow',epoch}`.

## Selectors

- `main[data-screen]`
- `[data-testid=amount]`, `[data-testid=tier]`, `[data-testid=back]`
- `button` named `Pay ...`

## Check

- Success: Pay goes to the link's redirect URL with the session id, and the control shows one charge.
- Decline: the declined screen shows, the control shows no charge and the link count is 0.
- Cancel: browser back and the Back link both return to `/`, with no charge.
- Expired: the expired screen shows and there is no button.
- Sold out: sell `capacity - 1` through the control, pay once, then the next payer sees `<title> is sold out.`.
- Early price: set the clock before the deadline, load the page, set it after, pay: the control shows the standard amount.
- No console errors, no request to any origin other than the preview server.
- Evidence under `evidence/6.2/`: `drive.json` and one screenshot per screen.
