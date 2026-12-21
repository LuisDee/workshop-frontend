---
summary: Covers `/`: title, buy link, no overflow, no console error, on desktop and every phone profile.
---

# Placeholder page

> Superseded 2026-12-13 by `film-indigo-front-page.md`: the placeholder copy and the scroll scene sample are gone from `/`. The facts checks below still hold.

The page at `/` shows the workshop title, date, price, a buy link and a scroll scene sample. A later task replaces the copy. The title and the buy link are what the page must keep.

## Sub-features

- `page-title` the tab title and the one `h1` are the workshop title from `src/content/workshops/`.
- `page-buy` the buy control is a plain `<a href>` that is visible on every profile.
- `page-fit` nothing is wider than the page area (no sideways scroll) on every profile.
- `page-clean` no console error, no page error, no request to another origin.

## How to get to it (user POV)

- Open `/` on a desktop browser.
- Open `/` on a phone, in Safari or in an in-app browser such as Instagram.

## Driving it with drive.mjs

Preconditions:

- A preview is running from `SKILL.md`, Launch, and `evidence/server.port` holds its port.

- **Desktop.** Run `node .claude/skills/verify-workshop/drive.mjs --origin "http://127.0.0.1:$(cat evidence/server.port)" --target desktop`. One `PASS  desktop-chromium-1440` line, exit 0, `evidence/drive-desktop-chromium-1440.png`.
- **Phones.** Run the same with `--target phones`. Seven `PASS` lines (three iPhones on WebKit, each with an `-in-app` twin, and `phone-galaxy-s24` on Chromium), exit 0, one `evidence/drive-<profile>.png` each.
- **Proof.** `evidence/drive.json` has a row per profile with `pass: true`, the `h1`, the `buyLink` (`A href=...`) and `scrollWidth` at most `configuredWidth`.

Evidence: `node .claude/skills/verify-workshop/drive.mjs --origin http://127.0.0.1:4321 --target desktop` exit 0, wrote `evidence/drive-desktop-chromium-1440.png`. The same with `--target phones` exit 0, wrote seven `evidence/drive-phone-*.png`. Run 2026-12-13, both write `evidence/drive.json` (the last run owns it).

Re-driven 2026-12-13 (task 7.8) on a local build of `main` (`f9f5250`), Node 22.23.4, `OFFLINE=true`: `node .claude/skills/verify-workshop/drive.mjs --origin http://127.0.0.1:4388 --target all --out <scratch>` exit 0, 8 `PASS` lines (desktop and seven phone profiles). Against the sandbox preview (PR 81 page) the same command exits 1: the `h1` reads `BEGINNER HEELS WORKSHOP` (upper-case text transform) where the title is `Beginner Heels Workshop`, and console errors come from WebKit video controls and a 404 on `/api/availability/beginner-heels-workshop`. That is the PR 81 page, not `main`, and no file here changes for it. Table: `docs/evidence/7.8/README.md`.

## Gotchas

- The `h1` is the workshop title (`Beginner Heels Workshop` today), not `Workshop`. The check is that it equals the page title, so a content change does not break it.
- The buy link today points to the in-page anchor `#motion-sample`. The Stripe Payment Link task replaces it. `drive.mjs` only requires an `<a href>`.
- Playwright injects a stylesheet when it takes a screenshot. WebKit refuses it under the page's policy and logs a console error. `drive.mjs` stops listening before the screenshot. A hand-written driver that screenshots before it reads the console will see a false error on iPhone profiles.
- `scrollWidth` is compared with the configured width, not `innerWidth`. Chromium with `isMobile` grows `innerWidth` to fit wide content and would hide an overflow.
