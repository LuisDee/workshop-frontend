---
summary: Covers the temporary E4 front page on `/`, with its facts from the content file, the plain buy links, the pinned What to expect scene, JavaScript off, reduced motion and frozen scenes.
---

# E4 front page

The page at `/` is the owner's stand-in design (task 3.1g). The contract is `DESIGN.md`, section "Temporary: E4 front page". Source: `src/pages/index.astro`, `src/styles/e4.css`, `src/motion/scenes/`. Every fact comes from `src/content/workshops/` and `src/content/site.json`.

## Sub-features

- `e4-facts` the title, the date ("23rd Jan" style), hosts, price, early bird, venue and the six steps match the content file.
- `e4-buy-links` the sticky pill (`buy-link`) and the big button (`buy-link-band`) are plain `<a href>` to the checkout URL, with JavaScript off too.
- `e4-pill-hides` the sticky pill hides while the big button is fully on screen (`?freeze=buy-pill:0.5`).
- `e4-expect-pinned` What to expect holds the screen and shows one step at a time, with a rail of dots (`?freeze=expect:<0..1>`).
- `e4-expect-fit` on every phone project, each of the six step titles frozen on screen (`?freeze=expect:<p>`) ends inside the plate and before the dots rail, and with reduced motion the plain list stays inside the plate (`tests/e2e/expect-cards.spec.ts`).
- `e4-reduced` with reduced motion the six steps are a plain list and no video plays.
- `e4-nojs` with JavaScript off every section and step shows, videos stay on their poster.
- `e4-intro-sound` the intro video starts muted and (with motion) autoplays in view; the "Sound on" button (`aria-pressed`) toggles `video.muted` with Enter and Space, also with reduced motion where nothing autoplays; no other sound control exists and hero and floor loops are silent (`tests/e2e/front-page.spec.ts`, `tests/unit/reel-audio.test.ts`).
- `e4-intro-controls` with script the intro video has no native controls. One play and pause button, then the "Sound on" button, reach focus in that order, sit above the video, and show a focus ring (`tests/e2e/accessibility.spec.ts`, keyboard walk on `/`).
- `e4-hero-faces` at 402 wide (`devices['iPhone 17']`) the title block sits in the lower half and both dancers' faces stay clear of the title and the dark scrim.
- `e4-contact-tall` on a tall viewport the Contact block still finishes its rise, because the rise start is clamped to the end of the page.
- `e4-contrast` the text over the hero video, the pill, the sound button and the What to expect plate pass contrast on a frozen page (`?freeze=hero-parallax:0`), measured on the text's own line boxes (`tests/e2e/accessibility.spec.ts`, text over video).
- `e4-phone` on `devices['iPhone 17']` (WebKit) the title, the pill and the hero are fully on screen at load and nothing scrolls sideways.

## How to get to it (user POV)

- Open `/`. Scroll: hero, buy band, intro video, "The workshop", What to expect (holds while you scroll), Contact us.
- Add `?freeze=<scene>:<0..1>` to hold a scene. Scenes: `hero-parallax`, `band-parallax`, `rise-band`, `rise-intro`, `rise-lead`, `expect`, `rise-contact`, `buy-pill`.

## Driving it with Playwright

Preconditions:

- A preview is running from `SKILL.md`, Launch.

- **Specs.** `npx playwright test --project=offline-desktop --project=phone-iphone-17 tests/e2e/front-page.spec.ts tests/e2e/expect-cards.spec.ts tests/e2e/motion.spec.ts tests/e2e/visible-at-load.spec.ts`. Exit 0.
- **Screenshots.** Three scroll points on `devices['iPhone 17']` WebKit and on the desktop project (1440 x 900), written to `docs/evidence/3.1g/`. Scale to 1000 px before looking.
- **Seeded fault.** `node scripts/sabotage.mjs --only hidden-until-script` prints `CAUGHT`.

Evidence: the specs exit 0 on 2026-12-13 (158 passed for the whole e2e suite on both projects). Screenshots in `docs/evidence/3.1g/`.

## Gotchas

- Playwright's WebKit logs `Button failed to load ... placard` for any `<video>`. `tests/e2e/security-headers.spec.ts` ignores that one message, and `fixtures.ts` treats a `blob:` URL of the page's own origin as local.
- The intro video is 8.5 MB with its soundtrack (over the 1 MB budget) and `preload="none"`. See `docs/decisions/media.md`.
- A frozen scene pauses GSAP's global timeline. Scenes that play once (`rise-*`) rest at 1 when another scene is held.
