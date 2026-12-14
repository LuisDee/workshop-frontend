---
summary: Covers the buy link, the content and the scroll on `/` while GSAP, the video files or the fonts are blocked, after the network drops, and on a slow 3G network.
---

# Failure drills

What a visitor still gets on `/` when part of the page fails to load. Sources: `tests/e2e/failure-drills.spec.ts`, `tests/e2e/drill-helpers.ts`, `scripts/lib/slow-route.mjs`, `src/pages/index.astro`.

## Sub-features

- `gsap-blocked` the chunk that imports GSAP is aborted. Found by its content, not its hash.
- `video-blocked` every `.mp4` and `.webm` and every `media` request is aborted.
- `fonts-blocked` every `.woff`, `.woff2` and every `font` request is aborted.
- `offline-after-load` the page loads, the context goes offline, and goes back online before the buy link is pressed.
- `slow-3g` Chromium uses `Network.emulateNetworkConditions` (1.6 Mbps down, 750 ms latency). WebKit has no throttle, so a route holds every request 1.5 s. The title of each test says which.
- `survives` after each drill: `buy-link` is visible and has the href `/offline/checkout/<slug>`, the `h1` is the workshop title, every `section` and `[data-scene]` has height, no text inside them has opacity 0 or `visibility: hidden`, the page scrolls to the bottom and the last section is on screen, and pressing the link reaches the checkout screen. Nothing names a section, so a page with more sections is held to the same list.

## How to get to it (user POV)

- A visitor on a poor connection or with a blocking extension opens `/`, reads the offer and presses `Buy a ticket`.

## Driving it with Playwright

Preconditions:

- Nothing to launch. Playwright builds and serves the offline site itself.

- **Spec.** Run `npx playwright test tests/e2e/failure-drills.spec.ts --project=offline-desktop --project=phone-iphone-17 --workers=2`. Exit 0. Each slow 3G test runs on one engine and is skipped on the other.
- **Evidence.** Set `DRILL_EVIDENCE_DIR=<folder>` to write one contact sheet per drill and project, `<drill>-<project>.png`, five scroll positions from top to bottom. Without it nothing is written. Task 7.4 keeps them under `docs/evidence/7.4/main` and `docs/evidence/7.4/front-page` (the run against `task/3.1g-e4-front-page`, 10 passed).
- **Seeded faults.** `scripts/faults/checks/e2e-buy-link-hidden-*` and `e2e-buy-link-loses-its-address-when-the-network-drops.mjs` each break one drill. Run one with `node scripts/check-the-checks.mjs "<part of the name>"`.

Re-driven 2026-12-13 (task 7.8) on a local build of `main` (`f9f5250`), Node 22.23.4, `OFFLINE=true`: `npm run test:e2e -- tests/e2e/failure-drills.spec.ts --project=offline-desktop --workers=2` exit 0, 5 passed and 1 skipped, and `phone-iphone-17` exit 0, 5 passed and 1 skipped (the slow 3G drill for the other engine). Table: `docs/evidence/7.8/README.md`.

## Gotchas

- The Content Security Policy allows no inline script and no inline style that Astro did not hash. A seeded fault must use a bundled `<script>` and a `<style>` block, or the fault does nothing.
- A fault that waits on the GSAP chunk must live in the same `<script>` as the motion import. A second `<script>` is a second chunk and is not blocked.
- Never Read a full-size contact sheet. Ask a subagent to describe a copy scaled to 1000 px.
