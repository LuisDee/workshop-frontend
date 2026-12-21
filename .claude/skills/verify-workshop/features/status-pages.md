---
summary: Covers `/thanks/`, `/cancelled/` and the 404 page, with the words, no payment claim, `noindex`, headers and JavaScript off.
---

# Status pages

Three pages answer a buyer who pays, backs out or mistypes an address. None claims anything about the payment, because a static page cannot know. Sources: `src/pages/thanks/index.astro`, `src/pages/cancelled/index.astro`, `src/pages/404.astro` and the shared layout `src/layouts/Layout.astro` (see `page-shell.md`). The two paths come from `SUCCESS_PATH` and `CANCEL_PATH` in `src/stripe/desired.ts`.

## Sub-features

- `status-thanks` `/thanks/` has `h1` `Thank you`, a line saying that if the visitor paid Stripe emails the receipt, then the workshop title, date, time range with the short zone name (PST for January, PDT in summer) and place from `src/content/workshops/`. The place is the venue name and the street address from the file; it says "address to be confirmed" only while the file does.
- `status-thanks-claims` `/thanks/` has no order number, never shows the `session_id` from the URL, and has none of `confirmed`, `successful`, `order`.
- `status-cancelled` `/cancelled/` has `h1` `You left checkout`, a link `Back to the ticket` to `/`, and no claim about charges.
- `status-404` a missing path answers HTTP 404 with `h1` `Page not found` and a link to `/`.
- `status-contact` every page has a `Contact us` link, now in the shared footer, whose href is `contact.email` in `src/content/site.json`.
- `status-noindex` every page has `<meta name="robots" content="noindex">`, the five security headers, and no `<script>`. The shared layout adds a header, a skip link and a footer to each page, and `h1` stays one per page.

## How to get to it (user POV)

- A buyer finishes Stripe Checkout and Stripe redirects to `/thanks/?session_id=...`.
- Stripe Payment Links have no cancel URL, so nothing sends a buyer to `/cancelled/` today. A visitor reaches it only by a link or by typing it.
- A visitor types or follows a wrong address and lands on the 404 page.

## Driving it with Playwright

Preconditions:

- A preview is running from `SKILL.md`, Launch.

- **Spec.** Run `npx playwright test tests/e2e/status-pages.spec.ts --project=offline-desktop --project=phone-iphone-17 --workers=2`. All 34 tests pass. Exit 0.
- **Journey.** Drive `/thanks/?session_id=cs_test_abc`, `/cancelled/` and `/no-such-page` in desktop Chromium and in WebKit with `devices['iPhone 17']`. Statuses are 200, 200 and 404, each page has one `h1`, a visible `a[href^="mailto:"]`, `meta[name=robots]` with `noindex`, no horizontal overflow, no console error, no request to another origin. Save screenshots as `evidence/status-pages-<page>-<desktop|iphone-17>.png` and the result as `evidence/status-pages-drive.json`.

Evidence: the spec run exit 0, 34 passed. The journey ran once on 2026-12-13 on all six page and engine pairs and wrote `evidence/status-pages-drive.json` and six screenshots.

Re-driven 2026-12-13 (task 7.8) on a local build of `main` (`f9f5250`), Node 22.23.4, `OFFLINE=true`: `npm run test:e2e -- tests/e2e/status-pages.spec.ts --project=offline-desktop --workers=2` exit 0, 17 passed, and `phone-iphone-17` exit 0, 17 passed (34 in all). On the sandbox preview `/thanks` and `/cancelled` answer 307 to the slash form, which answers 200. Table: `docs/evidence/7.8/README.md`.

## Gotchas

- Read the console before the screenshot. WebKit's full-page screenshot logs a style-src refusal on every page, `/` included. The missing path also logs the browser's own `404` resource line.
- Without `assets.notFoundHandling: '404-page'` in `cloudflare.config.ts` a missing path returns an empty 404. The spec fails if the page body is missing.
- Never Read a full-size screenshot. Ask a subagent to describe a copy scaled to 1000 px.
