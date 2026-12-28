---
summary: Covers the Film in indigo front page on `/`, with its facts from the content file, the plain buy links, the What to expect scene, the "Your time" row, the policy pop-ups, JavaScript off, reduced motion and frozen scenes.
---

# Film in indigo front page

The page at `/` is the owner's chosen design (task 3.5). The contract is `DESIGN.md`, section "Film in indigo". Source: `src/pages/index.astro`, `src/styles/film.css`, `src/motion/scenes/`, `src/ui/`. Every fact comes from `src/content/workshops/`, `src/content/site.json` and `src/content/policies.json`.

## Sub-features

- `film-facts` the title, hosts line, date, "Time (PST)", venue and street address "Mihran K Studios, 135 N Victory Blvd, Burbank, CA 91502", price today, the early-bird sentence with "11:59 PM EST" while available and the intro heading "Building on heels basics" with its lead line, three highlights (a title and one line each) and closing line (`intro` in the content file, no hours line or hosts sentence) and the six steps with their descriptions match the content file (`tests/e2e/front-page.spec.ts`).
- `film-intro-panel` the intro heading, lead, highlights and closing line sit on a frosted glass panel with the ticket card's material and its 28px corners, never a pill (`tests/e2e/front-page.spec.ts`).
- `film-buy-links` the hero button (`buy-link`) and the ticket button (`buy-link-ticket`) are plain `<a href>` to the checkout URL, with JavaScript off too (`tests/e2e/buy-flow.spec.ts`).
- `film-sale-states` each sale state shows its own label and note, and a closed state has no link (`tests/unit/sale-view.test.ts`, `tests/unit/home-sale-states.test.ts`).
- `film-expect-scrub` as you scroll, each step in What to expect takes its turn near 40% down the window, and every step gets one (`tests/e2e/expect-cards.spec.ts`, `tests/e2e/laptop-layout.spec.ts`; `?freeze=expect:<0..1>`).
- `film-reduced` with reduced motion What to expect is a plain list with every description shown, nothing moves and no clip plays (`tests/e2e/motion.spec.ts`).
- `film-nojs` with JavaScript off every section and step shows, the footer links reach the policy pages, and the clips stay on their poster (`tests/e2e/motion.spec.ts`, `tests/e2e/dialogs.spec.ts`).
- `film-low-power` when the phone refuses to start a clip (iPhone Low Power Mode), the top shows a still of Deja and Steph walking side by side and the tickets section the full-length still of both; the first touch or key press starts the loops (`tests/e2e/low-power.spec.ts`).
- `film-your-time` a visitor in another zone sees a "Your time" row with the start and end in their zone; one in the venue zone sees none (`tests/e2e/front-page.spec.ts`).
- `film-dialogs` the four footer links open a pop-up over the page and close on the X, Escape and a press outside, with focus back on the link (`tests/e2e/dialogs.spec.ts`).
- `film-no-sideways` nothing scrolls sideways on `devices['iPhone 17']`, 1440x900, 1280x640, 1512x830 and 1024x768 (`tests/e2e/visible-at-load.spec.ts`, `tests/e2e/laptop-layout.spec.ts`).
- `film-resize` crossing 1024px both ways recomputes the step lines with no reload (`tests/e2e/laptop-layout.spec.ts`).
- `film-contrast` the text over the hero video and the glass cards passes contrast on a frozen page (`tests/e2e/accessibility.spec.ts`).
- `film-no-places-count` the page shows no places-left count; early sellout changes the ticket and leaves Buy available. Only total sellout shows the Instagram follow line (`tests/e2e/buy-flow.spec.ts`).

## How to get to it (user POV)

- Open `/`. Scroll: hero with the title and Buy now, the intro (a heading, a lead line, three highlights split by thin rules and a serif closing line, the card inside the screen with equal side margins, readable at the `devices['iPhone 17']` width), What to expect, Tickets, Contact, the footer. The footer links open Refund policy, Privacy, Terms and Questions over the page.
- Add `?freeze=<scene>:<0..1>` to hold a scene. Scenes: `hero-parallax`, `expect-drift`, `tickets-parallax`, `expect`.

## Driving it with Playwright

Preconditions:

- A preview is running from `SKILL.md`, Launch.

- **Specs.** `npx playwright test --project=offline-desktop --project=phone-iphone-17 tests/e2e/front-page.spec.ts tests/e2e/expect-cards.spec.ts tests/e2e/motion.spec.ts tests/e2e/dialogs.spec.ts tests/e2e/laptop-layout.spec.ts tests/e2e/visible-at-load.spec.ts`. Exit 0.
- **Screenshots.** The hero, What to expect frozen at 0, 0.5 and 1, Tickets, Contact and one open pop-up on `devices['iPhone 17']` WebKit, 1440x900 and 1280x640, under `evidence/3.5/`. Scale to 1000 px before looking.
- **Seeded fault.** `node scripts/sabotage.mjs --only hidden-until-script` prints `CAUGHT`.

## Gotchas

- Playwright's headless WebKit draws no `backdrop-filter`, not even on a plain fixed `div`. The page behind a pop-up looks sharp in a WebKit screenshot and blurred on a real phone. DESIGN.md records it; the phone sheet fill is stronger for that reason.
- Playwright's WebKit logs `Button failed to load ... placard` for any `<video>`. `tests/e2e/security-headers.spec.ts` ignores that one message.
- The four clips are H.264 only and over the media budgets. See `docs/decisions/media.md`.
- A frozen scene pauses GSAP's global timeline.
