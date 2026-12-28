---
summary: Covers the facts block on `/` and the offline `/offline/workshop-block/<state>` pages: title, time with zone, venue, price and early bird, the seven availability states, JavaScript off.
---

# Workshop block

The block at the top of `/` tells a visitor what, when, where and how much, and whether places are left. Everything is built into the HTML from `src/content/workshops/` through `workshopBlockView` in `src/lib/workshop-block.ts`; no script is needed. Sources: `src/components/WorkshopBlock.astro`, `src/pages/index.astro`. The buy control is a plain link placed in the block's `buy` slot and is owned by the buy-flow task, not by this block.

> Since task 3.5 `/` no longer renders this block. It is rendered only at `/offline/workshop-block/<state>/`; the front page shows the same facts in the hero and the ticket card (`film-indigo-front-page.md`). The checks below hold for the block route.

## Sub-features

- `block-facts` `workshop-title`, `workshop-when` (a `<time>` whose `datetime` is the content file's start), `workshop-zone` (the IANA zone name), `workshop-venue` (the venue name and the street address, `Mihran K Studios, 135 N Victory Blvd, Burbank, CA 91502`; "address to be confirmed" only while the file says so) and `workshop-price` (amount with the currency code, `$65.00 USD`).
- `block-when-zone` the time range carries the venue zone's short name (`PST`; the front page words it `Time (PST)`) and reads the same whatever the browser locale and time zone.
- `block-early-bird` while `priceAt` says early, `workshop-price` always shows the standard price, so it never goes stale, and `workshop-early-bird` is one sentence: early price, deadline with zone, then the standard price. After the deadline the standard price shows and the sentence reads “Early bird has sold out.” when early has a limit; without one it is gone `workshop-price-note` says the checkout shows the final price.
- `block-states` `workshop-state` reads `Limited places` (open or unknown places), `N places left` (known, 10 or fewer), `Sold out` (file status or a known count of zero), `Tickets are not on sale yet`, `This workshop is canceled`, `Ticket sales have closed`. It never shows a count it does not know and never says sold out from an unknown read. On `/` an on-sale block leaves the paragraph out (`live` prop), because the live availability line in the buy slot owns the wording; the offline routes keep it.
- `block-offline-routes` with `OFFLINE=true` the build also prerenders `/offline/workshop-block/<state>/` for `open`, `few-left`, `sold-out`, `unknown`, `draft`, `cancelled`, `closed`, from the real workshop file with fixed places and time. An `OFFLINE=false` build has none of them.

## How to get to it (user POV)

- A visitor opens `/` and reads the block before the buy link.
- A tester opens each `/offline/workshop-block/<state>/` page to see a state the real file is not in.

## Driving it with Playwright

Preconditions:

- A preview is running from `SKILL.md`, Launch, built with `OFFLINE=true`.

- **Spec.** Run `npx playwright test tests/e2e/workshop-block.spec.ts --project=offline-desktop --project=phone-iphone-17 --workers=2`. Every state, with JavaScript on and off, the `de-DE` and `Asia/Tokyo` visitor, and zero axe violations. Exit 0.
- **Unit.** Run `npx vitest run tests/unit/workshop-block.test.ts tests/unit/workshop-block-build.test.ts`.
- **Journey.** Drive the seven state pages in desktop Chromium and in WebKit with `devices['iPhone 17']`, JavaScript on and off. Each answers 200, shows the title, time range with `PST`, zone, venue, price, early-bird sentence (not on `closed`) and the state wording, with no horizontal overflow. Save `evidence/workshop-block-drive.json` and `evidence/workshop-block-few-left-<desktop|iphone-17>.png`.

Evidence: the journey ran once on 2026-12-13, 28 page loads, all 200, no overflow, and wrote `evidence/workshop-block-drive.json` and two screenshots. The spec run is in the task report.

Re-driven 2026-12-13 (task 7.8) on a local build of `main` (`f9f5250`), Node 22.23.4, `OFFLINE=true`: `npm run test:e2e -- tests/e2e/workshop-block.spec.ts --project=offline-desktop --workers=2` exit 0, 30 passed, and `phone-iphone-17` exit 0, 30 passed. Table: `docs/evidence/7.8/README.md`.

## Gotchas

- The `/offline/*` paths need a prerendered page. A server-rendered route there answered 404 on the worker (found by the offline checkout task), so these routes are `prerender: true`.
- WebKit logs a `style-src` refusal on pages with inline styles, here the block's own style. Read the console before you screenshot and ignore that one line.
- The lab has a fixed clock. On the home page the latest selling tier, sellout, closure or the browser deadline changes the ticket without a build.
- Never Read a full-size screenshot. Ask a subagent to describe a copy scaled to 1000 px.
