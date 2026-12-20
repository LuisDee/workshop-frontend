---
summary: Covers axe on every built page, the keyboard path to the buy link, text over video on its worst frame and reduced motion, on desktop and the phone matrix.
---

# Accessibility

One spec, `tests/e2e/accessibility.spec.ts`, with its helpers in `tests/e2e/a11y-support.ts`, checks every page the build writes. The pages are found from the built output, so a page added later is covered with no edit. Source of the fixes it forced: `src/components/Contact.astro`.

## Sub-features

- `a11y-axe` every built page, the 404 page and each offline workshop block state, has no axe violation. The scan runs every default rule plus `target-size`. A `color-contrast` result axe cannot decide fails unless a video sample covers that element.
- `a11y-keyboard` Tab from page load reaches `[data-testid="buy-link"]`. At every stop the element is in the viewport, not covered, and its pixels differ between focused and blurred. A focus trap or a loop fails and names the last stops.
- `a11y-video-contrast` for every text element over a `<video>`, the video is seeked to six frames from 0 to its end and the text box is read with the text hidden. The 5th-percentile contrast must reach 3 for large text and 4.5 otherwise. `main` has no video, so a fixture clip proves a scrim passes and bare text fails.
- `a11y-reduced-motion` with `prefers-reduced-motion: reduce`, no video plays and no CSS animation or transition longer than 10 ms runs on a visible element, on every page.

## How to get to it (user POV)

- Press Tab from the top of `/`: skip link, header link, buy link, contact links, footer links. Each shows a focus mark.

## Driving it with Playwright

Preconditions:

- Nothing to start by hand, the Playwright web server builds and previews the site.

- **Spec.** Run `npx playwright test tests/e2e/accessibility.spec.ts --project=offline-desktop --project=phone-iphone-17`. It passed 54 tests when written. On `main` at `f9f5250` (2026-12-13, task 7.8) it exits 1 with 4 failures on each project (`/faq/`, `/privacy/`, `/refund/`, `/terms/`, `target-size`, see Gotchas).
- **Seeded faults.** `node scripts/check-the-checks.mjs --group=commands "a11y:"` prints `PASS` for a contact link with no name, a text colour that fails contrast and a focus trap on the buy link.

Evidence: both runs above, 2026-12-13. Re-driven 2026-12-13 (task 7.8) on `main` (`f9f5250`): `npm run test:e2e -- tests/e2e/accessibility.spec.ts --project=offline-desktop --workers=2` exit 1 (35 passed, 4 failed), and `--project=phone-iphone-17` exit 1 (34 passed, 4 failed, 1 skipped). Table: `docs/evidence/7.8/README.md`.

## Gotchas

- WebKit on macOS does not Tab to links. The walk presses `Alt+Tab` there, and `Tab` everywhere else.
- Inline scripts are blocked by the page policy unless Astro hashes them, so a seeded fault that adds a script must use a bundled `<script>`, not `is:inline`.
- The fixture clip has white and black areas. Light text on it needs a scrim, as a real hero would have.
- **Open fault, 2026-12-13 (task 7.8).** `/faq/`, `/privacy/`, `/refund/` and `/terms/` fail `a11y-axe` on `offline-desktop` (35 passed, 4 failed) and `phone-iphone-17` (34 passed, 4 failed, 1 skipped). The reported rule is `target-size` on the `mailto:` and `wa.me` links of the contact block, which measure 79x19 and 75x19 px (24 px is the floor) in both desktop Chromium and iPhone 17 WebKit. The file is right and the page is wrong: do not widen the rule. Screenshots in `docs/evidence/7.8/fault-faq-target-size-*.png`. Update 2026-12-20 (task 6.22): the `mailto:` and `wa.me` links are gone from the contact block, which now holds the two Instagram links. Run `a11y-axe` on these four pages to see whether the fault remains.
