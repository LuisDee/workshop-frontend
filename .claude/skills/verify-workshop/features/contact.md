---
summary: Covers the contact region on `/`, with one Instagram link per host and no email link, JavaScript off and the link format rules.
---

# Contact

The page at `/` has a contact region headed "Contact us" with one Instagram pill per host. There is no email link: the owner dropped the placeholder address on 2026-12-13, so `contact.email` is optional in the schema and absent from `src/content/site.json`. Every word and link comes from `contact` in that file. Source: `src/components/Contact.astro`, mounted in `src/pages/index.astro`, styled by `src/styles/e4.css`. There is no WhatsApp route (owner, 2026-12-20). The footer "Contact us" link goes to `/#contact` while no email is set.

## Sub-features

- `contact-heading` a heading named `emailLabel` ("Contact us") labels the region.
- `contact-no-mailto` the page has no `mailto:` link, and the region has exactly one link per host.
- `contact-hosts` exactly one link per entry in `contact.hosts`, with accessible name `host.label`, visible text `host.name`, href `host.instagram`, `target="_blank"` and `rel` with `noopener`.
- `contact-no-js` the same links exist with JavaScript off, because they are plain anchors.
- `contact-clean` no console error, no sideways overflow, no request to another origin.
- `contact-links-valid` a host link with a query string, fragment, trailing slash or other host fails the content schema (`tests/unit/content-schema.test.ts`).

## How to get to it (user POV)

- Scroll `/` to the last section, below What to expect.
- Tap a host name to open that host's Instagram profile in a new tab.

## Driving it with Playwright

Preconditions:

- A preview is running from `SKILL.md`, Launch.

- **Spec.** Run `npx playwright test tests/e2e/contact.spec.ts --project=offline-desktop --project=phone-iphone-17`. All 4 tests pass (each runs with JavaScript on and off). Exit 0.
- **Journey.** Open `/` in desktop Chromium and in WebKit with `devices['iPhone 17']`. Status 200, two links in the `contact` region with the hrefs from `site.json` in order (each host), no `mailto:` anywhere, `target` `_blank` and `rel` `noopener noreferrer` on the host links, no horizontal overflow, no console error, no request to another origin. Save `evidence/contact-drive.json` and `evidence/contact-<desktop|iphone-17>.png`.
- **Seeded fault.** `node scripts/sabotage.mjs --only missing-host-link` prints `CAUGHT`: one host link is not rendered and the spec fails.

Evidence: the spec run exit 0, 4 passed (re-run 2026-12-13 after the email was dropped, with the E4 page). The earlier journey wrote `evidence/contact-drive.json`; re-run it for the new two-link region.

Re-driven 2026-12-13 (task 7.8) on a local build of `main` (`f9f5250`), Node 22.23.4, `OFFLINE=true`: `npm run test:e2e -- tests/e2e/contact.spec.ts --project=offline-desktop --workers=2` exit 0, 2 passed, and `phone-iphone-17` exit 0, 2 passed. Table: `docs/evidence/7.8/README.md`.

## Gotchas

- Read the console before the screenshot. WebKit logs a style-src refusal on a screenshot (see `placeholder.md`).
- Never Read a full-size screenshot. Ask a subagent to describe a copy scaled to 1000 px.
- To show an email later, add `email` (a `mailto:` link) to `site.json`. The component then renders it above the pills and the footer link uses it.
