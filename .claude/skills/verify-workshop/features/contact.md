---
summary: Covers the contact region on `/`, with the email link, one Instagram link per host, JavaScript off and the link format rules.
---

# Contact

The page at `/` has a contact region with one email link and one Instagram link per host. Every word and link comes from `contact` in `src/content/site.json`. Source: `src/components/Contact.astro`, mounted in `src/pages/index.astro`. The region has structure only, no styling yet. The email is a placeholder (`emailIsPlaceholder`) and WhatsApp is not shown (open, Q32).

## Sub-features

- `contact-email` one link named `emailLabel` whose href is `contact.email`, a `mailto:` link.
- `contact-hosts` exactly one link per entry in `contact.hosts`, with accessible name `host.label`, visible text `host.name`, href `host.instagram`, `target="_blank"` and `rel` with `noopener`.
- `contact-no-js` the same links exist with JavaScript off, because they are plain anchors.
- `contact-clean` no console error, no sideways overflow, no request to another origin.
- `contact-links-valid` a host link with a query string, fragment, trailing slash or other host fails the content schema (`tests/unit/content-schema.test.ts`).

## How to get to it (user POV)

- Scroll `/` to the region between the buy paragraph and the motion sample.
- Tap the email link to open the mail app. Tap a host name to open that host's Instagram profile in a new tab.

## Driving it with Playwright

Preconditions:

- A preview is running from `SKILL.md`, Launch.

- **Spec.** Run `npx playwright test tests/e2e/contact.spec.ts --project=offline-desktop --project=phone-iphone-17`. All 4 tests pass (each runs with JavaScript on and off). Exit 0.
- **Journey.** Open `/` in desktop Chromium and in WebKit with `devices['iPhone 17']`. Status 200, three links in the `contact` region with the hrefs from `site.json` in order (email, then each host), `target` `_blank` and `rel` `noopener noreferrer` on the host links, no horizontal overflow, no console error, no request to another origin. Save `evidence/contact-drive.json` and `evidence/contact-<desktop|iphone-17>.png`.
- **Seeded fault.** `node scripts/sabotage.mjs --only missing-host-link` prints `CAUGHT`: one host link is not rendered and the spec fails.

Evidence: the spec run exit 0, 4 passed. The journey ran once on 2026-12-13 on both engines, both `pass: true`, and wrote `evidence/contact-drive.json` and two screenshots.

Re-driven 2026-12-13 (task 7.8) on a local build of `main` (`f9f5250`), Node 22.23.4, `OFFLINE=true`: `npm run test:e2e -- tests/e2e/contact.spec.ts --project=offline-desktop --workers=2` exit 0, 2 passed, and `phone-iphone-17` exit 0, 2 passed. Table: `docs/evidence/7.8/README.md`.

## Gotchas

- Read the console before the screenshot. WebKit logs a style-src refusal on a screenshot (see `placeholder.md`).
- Never Read a full-size screenshot. Ask a subagent to describe a copy scaled to 1000 px.
- The email is `hello@example.com` until the owner gives the real address. Replace it in `site.json` and set `emailIsPlaceholder` to `false`.
