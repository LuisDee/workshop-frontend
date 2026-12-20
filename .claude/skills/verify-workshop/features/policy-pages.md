---
summary: Covers /refund, /privacy, /terms and /faq, the footer links, the OWNER TO CONFIRM marks, and the production build that stops while any mark remains.
---

# Policy pages and FAQ

A buyer can find the refund, privacy and terms pages and the FAQ from the footer of the shared layout (`src/layouts/Layout.astro`), which builds it from `POLICY_LINKS` in `src/lib/policy-links.ts`. The pages render inside that layout, so there is no footer or html shell of their own. The words live in `src/content/pages/*.json`, and every legal or commercial promise is a `placeholder` block that the page shows next to a visible `OWNER TO CONFIRM` mark. A production build (`APP_ENV=production`) stops while any such block remains.

## Sub-features

- `policy-footer` the footer on `/` and on each policy page lists every `POLICY_LINKS` entry, linking to `/refund/`, `/privacy/`, `/terms/` and `/faq/`. The order is the order of `POLICY_LINKS`; the page files have no `order` field, and a unit test fails when a page file and a `POLICY_LINKS` entry do not pair up (slug equals id, href is `/<id>/`).
- `policy-page` each page has one h1, a banner, a main and a contentinfo landmark (from the layout, with a skip link), the title and description from its file, and no sideways scroll.
- `policy-marker` every placeholder block shows the `OWNER TO CONFIRM` mark. No price, date, venue or capacity from the workshop file appears on these pages.
- `policy-no-js` with JavaScript off the whole text and every mark are present.
- `policy-guard` `APP_ENV=production npm run build` exits non-zero with `owner text guard: N placeholder(s) remain` while a placeholder remains. A development build passes.
- `policy-link-size` the contact links and link blocks on each page are at least 24x24 CSS pixels (WCAG 2.5.8); `tests/e2e/accessibility.spec.ts` fails on axe `target-size` otherwise.
- `policy-headers` each page carries the five security headers.

## How to get to it (user POV)

- A visitor scrolls to the footer of the home page and taps Refund policy, Privacy policy, Terms or FAQ.
- The FAQ answers link to `/refund`, and the contact block gives email (when present) and the two Instagram links from `src/content/site.json`, with no WhatsApp.
- The owner opens a page, sees each `OWNER TO CONFIRM` mark, and replaces that block's wording. The mark goes away when the block's `kind` is changed from `placeholder` to `text`.

## Driving it with Playwright

Preconditions:

- Nothing runs yet. The spec builds and serves its own preview.

- **Pages in the browser.** Run `npx playwright test tests/e2e/policy-pages.spec.ts --project=offline-desktop`, then `--project=phone-iphone-17`. Each run passes (footer links from `POLICY_LINKS`, landmarks, axe, marks, no workshop facts, no sideways scroll, headers, JavaScript off, contact links). Exit 0.
- **Content and schema.** Run `npx vitest run tests/unit/pages-schema.test.ts tests/unit/pages-content.test.ts`. The files parse, pair with `POLICY_LINKS`, hold no marker string, and the refund file holds only the more-payments-than-places case. Exit 0.
- **Guard.** Run `npx vitest run tests/unit/owner-text-guard.test.ts`. A production build exits non-zero and prints both `owner text guard` and `rule "account-pinned" broken`, so neither hides the other. A development build exits 0.
- **Look.** Open `/refund` and `/faq` in the preview and read the marks by eye. The look is the placeholder style, not a design.

Evidence: 2026-12-13, `npm run test:e2e -- tests/e2e/policy-pages.spec.ts --project=offline-desktop` exit 0, 27 passed, and the same spec on `phone-iphone-17`, 27 passed. Full `npm run verify` is pending the Overseer train run.

Re-driven 2026-12-13 (task 7.8) on a local build of `main` (`f9f5250`), Node 22.23.4, `OFFLINE=true`: `npm run test:e2e -- tests/e2e/policy-pages.spec.ts --project=offline-desktop --workers=2` exit 0, 27 passed, and `phone-iphone-17` exit 0, 27 passed. `accessibility.spec.ts` fails `target-size` on these four pages, see `accessibility.md`. Table: `docs/evidence/7.8/README.md`.

## Gotchas

- The owner text check runs inside `environmentGuard` in `src/env/integration.ts` and reports with the environment rules in one error. A separate guard listed first would hide `secret-key-mode` and `account-pinned` from `build-guard.test.ts`, and one listed second would never run, because every production build fails `account-pinned` until the account is pinned.
- The marker string lives once, in `src/lib/pages-schema.ts`. Content files never contain it, and a unit test fails if one does.
- The FAQ answer about the buy link is a placeholder block, because the home page buy link is still an anchor to the sample scene until the payment task wires it.
- The workshop price, date and venue must never be typed in these files. The lint gate and the e2e spec both fail on them.
