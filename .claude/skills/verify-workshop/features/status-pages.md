# Feature: status pages

Source: `src/pages/thanks/index.astro`, `src/pages/cancelled/index.astro`, `src/pages/404.astro`, layout `src/layouts/StatusPage.astro`. Routes: `/thanks/`, `/cancelled/`, and any missing path such as `/no-such-page`.

## What they show

- `/thanks/`: `h1` `Thank you`, a line saying Stripe sends the receipt by email, then the workshop title, date, time range with zone, and place, all from `src/content/workshops/`. While the address is still to be confirmed the place says `address to be confirmed`.
- `/cancelled/`: `h1` `You left checkout`, a link `Back to the ticket` to `/`.
- Missing path: HTTP 404, `h1` `Page not found`, a link to `/`.
- Every page has a `Contact us` link whose href is `contact.email` from `src/content/site.json`.
- Every page has `<meta name="robots" content="noindex">` and no `<script>`.

## Selectors

- `h1` (exactly one)
- `main p`
- `a[href^="mailto:"]`
- `meta[name=robots]`

## Check

Drive each page in desktop Chromium and in WebKit with `devices['iPhone 17']`.

- Status is 200, 200 and 404.
- `h1` text matches the list above.
- `/thanks/?session_id=cs_test_abc` does not contain `cs_test_abc`, and the page text has none of `confirmed` (apart from `to be confirmed`), `successful`, `order`.
- `/cancelled/` text has none of `no charge`, `not charged`, `nothing was charged`.
- The `mailto:` link is visible.
- Page has no horizontal overflow (`scrollWidth <= clientWidth`).
- No console errors, no page errors, no request to another origin. Read the console before the screenshot: WebKit's full-page screenshot logs a style-src refusal on every page, `/` included. The missing path also logs the browser's own `404` resource line, which is expected.
- Screenshots saved as `evidence/status-pages-<page>-<desktop|iphone-17>.png` (do not open full-size).
