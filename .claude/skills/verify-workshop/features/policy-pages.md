---
summary: Covers the refund, privacy, terms and FAQ pop-ups on the home page, the plain /refund, /privacy, /terms and /faq pages they fall back to, the OWNER TO CONFIRM mark on unapproved text, and the production build that stops while any text is unapproved.
---

# Policy pop-ups, policy pages and FAQ

A buyer finds the refund, privacy and terms text and the FAQ from the footer of the shared layout (`src/layouts/Layout.astro`), which builds the links from `POLICY_LINKS` in `src/lib/policy-links.ts`. On the home page each link opens a native `<dialog>` (`id="m-<id>"`, built in `src/pages/index.astro`). With JavaScript off, or on any other page, the same link goes to the plain page `/<id>/` (`src/pages/[slug].astro`). The words live once in `src/content/policies.json`, checked by `src/lib/policies-schema.ts`. Each document has an `approved` flag. While it is `false`, the dialog and the plain page show a visible `OWNER TO CONFIRM` mark. A production build (`APP_ENV=production`) stops while any document is unapproved.

## Sub-features

- `terms-tick-box` the buy control on `/` has a line beside it (`terms-note`, `terms-note-ticket`) saying that buying means agreeing to the terms, with a link to `/terms/`. The Checkout tick box is on, so the terms page is what the buyer agrees to. The `terms` document opens with `Your safety and responsibility`, placeholder wording that stays `approved: false` until the owner and Steph approve it. `tests/unit/waiver-on.test.ts` checks the order and the flag.
- `policy-footer` the footer on `/` and on each plain page lists every `POLICY_LINKS` entry as a link with `data-open="<id>"` and an href of `/refund/`, `/privacy/`, `/terms/` or `/faq/`, in the order of `POLICY_LINKS`. `tests/unit/policies-content.test.ts` fails when the file and `POLICY_LINKS` do not pair up (same ids in the same order, href is `/<id>/`).
- `policy-dialog` on `/`, the link opens that document's dialog over the page without leaving the page. It closes on the close button, on Escape and on a press outside the glass, and gives focus back to the link. A press that starts inside the glass and ends on the backdrop keeps it open. The page behind cannot scroll while it is open.
- `policy-page` each plain page has one h1, a main and a contentinfo landmark and no banner (from the layout, with a skip link), the tab title (the file's title, then ` | Steph x Deja`), the description from the file, the contact links from `src/content/site.json`, and no sideways scroll.
- `policy-marker` while `approved` is `false`, the dialog and the plain page show the `OWNER TO CONFIRM` mark. When it is `true`, the mark is gone. No price, date or venue from the workshop file appears in the text.
- `policy-no-js` with JavaScript off the footer links reach the plain pages and each shows its whole text and mark.
- `policy-guard` `APP_ENV=production npm run build` exits non-zero with `owner text guard: N placeholder(s) remain` while a document is unapproved. A development build passes.
- `policy-link-size` the contact links on each page are at least 24x24 CSS pixels (WCAG 2.5.8); `tests/e2e/accessibility.spec.ts` fails on axe `target-size` otherwise.
- `policy-headers` each plain page carries the five security headers.

## How to get to it (user POV)

- A visitor scrolls to the footer of the home page and taps Refund policy, Privacy policy, Terms or FAQ. A pop-up opens over the page.
- The same visitor with JavaScript off, or opening `/refund/` directly, reads the plain page.
- The FAQ answers sit in `<details>` rows, one open at a time, and the plain pages end with the contact block from `src/content/site.json`, with email when present and the two Instagram links and no WhatsApp.
- The owner opens a document, sees the `OWNER TO CONFIRM` mark, replaces the wording in `src/content/policies.json` and sets `approved` to `true`. The mark goes away.

## Driving it with Playwright

Preconditions:

- Nothing runs yet. The specs build and serve their own preview.

- **Plain pages in the browser.** Run `npx playwright test tests/e2e/policy-pages.spec.ts --project=offline-desktop`, then `--project=phone-iphone-17`. Footer links from `POLICY_LINKS`, landmarks, axe, marks, no workshop facts, no sideways scroll, headers, JavaScript off, contact links. Exit 0.
- **Pop-ups in the browser.** Run `npx playwright test tests/e2e/dialogs.spec.ts --project=offline-desktop`, then `--project=phone-iphone-17`. Each pop-up opens with the text from the file, closes the four ways, keeps focus right, and the JavaScript-off links reach the text. Exit 0.
- **Content and schema.** Run `npx vitest run tests/unit/policies-schema.test.ts tests/unit/policies-content.test.ts tests/unit/policy-links.test.ts`. The file parses, pairs with `POLICY_LINKS`, holds no marker string, and types no price, date or street. Exit 0.
- **Guard.** Run `npx vitest run tests/unit/owner-text-guard.test.ts`. A production build exits non-zero and prints both `owner text guard` and `rule "account-pinned" broken`, so neither hides the other. A development build exits 0.
- **Look.** Open `/` and tap each footer link, then open `/refund/` and `/faq/` in the preview, and read the marks by eye.

Evidence: none re-driven since the pop-ups replaced the page-only version. Hosted CI runs both specs; a local run goes in `evidence/` when the owner asks for one.

## Gotchas

- The owner text check runs inside `environmentGuard` in `src/env/integration.ts` and reports with the environment rules in one error. A separate guard listed first would hide `secret-key-mode` and `account-pinned` from `build-guard.test.ts`, and one listed second would never run, because every production build fails `account-pinned` until the account is pinned.
- The marker string lives once, in `src/lib/policies-schema.ts` (`OWNER_MARKER`). The content file never contains it, and a unit test fails if it does.
- The dialogs and the plain pages read the same `policies.json`. Change the words there only, never in a template.
- The workshop price, date and venue must never be typed in the policy file. The lint gate and the e2e spec both fail on them.
