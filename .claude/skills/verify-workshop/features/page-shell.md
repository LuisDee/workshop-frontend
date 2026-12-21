---
summary: Covers the layout every page shares, with head metadata, canonical link, `noindex` rules, landmarks, skip link and the footer policy links.
---

# Page shell

Every page shares one layout, so a browser, a screen reader and a search engine read each page the same way. Sources: `src/layouts/Layout.astro`, `src/lib/policy-links.ts`, `src/content/site.json` (`name`, `url`, `themeColor`) and `public/favicon.svg`. Pages are `/`, `/thanks/`, `/cancelled/` and the 404 page. A new page that does not use the layout fails `tests/e2e/shell.spec.ts`, which walks the built output.

## Sub-features

- `shell-head` every page has `lang="en"`, charset utf-8, a viewport with `initial-scale=1`, a non-empty title and description, a `theme-color` equal to `themeColor`, a local favicon at `/favicon.svg` and no request to another origin.
- `shell-canonical` every page has one canonical link equal to `url` in `site.json` plus the page path. The 404 page names `/404/`.
- `shell-indexing` `/` has no `robots` meta tag. `/thanks/`, `/cancelled/` and the 404 page have `noindex`. Preview hosts keep the `X-Robots-Tag` rule in `public/_headers`, scoped to `workers.dev`. `tests/unit/robots-headers.test.ts` parses that file.
- `shell-landmarks` every page has exactly one `header` (the site name linking to `/`), one `main` with `id="main"` and one `footer`, and one `h1` written by the page.
- `shell-skip-link` the first focusable element is `Skip to main content` with `href="#main"`. It is hidden until focused. Enter on it puts focus on `main`. It works with JavaScript off.
- `shell-footer` the footer has a list of the links in `POLICY_LINKS` (refund, privacy, terms, FAQ) and the `Contact us` link to `contact.email`. Task 5.7 built the four pages, so each answers 200.

## How to get to it (user POV)

- A visitor opens `/` and presses Tab once. The skip link appears at the top left. Enter jumps to the content.
- A screen reader user lists landmarks: main, contentinfo (no banner: the page has no top bar).
- A crawler reads the head of `/` and finds a canonical link, a description and no `noindex`.

## Driving it with Playwright

Preconditions:

- A preview is running from `SKILL.md`, Launch.

- **Spec.** Run `npx playwright test tests/e2e/shell.spec.ts --project=offline-desktop --project=phone-iphone-17 --workers=2`. Each built page runs the head, landmark, skip link, axe and JavaScript-off checks. The real Tab press check skips on the phone project. Exit 0.
- **Journey.** Drive `/`, `/thanks/?session_id=cs_test_abc`, `/cancelled/` and `/no-such-page` in desktop Chromium and in WebKit with `devices['iPhone 17']`. On desktop press Tab once and expect focus on `a[href="#main"]`. On both, activate the skip link and expect `document.activeElement.id` to be `main`. Expect one `header`, `main`, `footer` and `h1`, footer links `/refund/`, `/privacy/`, `/terms/`, `/faq/`, `noindex` everywhere except `/`, no horizontal overflow and no request to another origin. Save the result as `evidence/page-shell-drive.json` and screenshots as `evidence/page-shell-<page>-<desktop|iphone-17>.png` (`-skip` is the desktop frame with the skip link focused).

Evidence: `npx playwright test tests/e2e/shell.spec.ts --project=offline-desktop --project=phone-iphone-17 --workers=2` exit 0, 2026-12-13 (task 7.8): 91 passed on desktop, 76 passed and 15 skipped on iPhone 17 (the Tab press check, once per page). It was 46 and 4 before the policy and FAQ pages joined the built pages. The journey ran once on 2026-12-13 on all eight page and engine pairs (exit 0) and wrote `evidence/page-shell-drive.json` and 12 screenshots.

Re-driven 2026-12-13 (task 7.8) on a local build of `main` (`f9f5250`): the spec command above, exit 0 on both projects. Details in `docs/evidence/7.8/README.md`.

## Gotchas

- iOS WebKit does not Tab to links, so the phone project focuses the skip link by script and checks that it is first in document order instead. The real Tab press runs on desktop only.
- `site.json` `url` is a placeholder origin the owner must confirm. Canonical links follow it.
- Read the console before the screenshot. WebKit logs a style-src refusal on every page, and the missing path logs the browser's own `404` line.
- Never Read a full-size screenshot. Ask a subagent to describe a copy scaled to 1000 px.
