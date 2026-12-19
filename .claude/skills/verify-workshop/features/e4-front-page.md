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
- `e4-intro-sound` the intro video is not muted and stays paused at load, even in view; it plays with sound on the first press of play; no sound button exists and hero and floor loops are silent (`tests/e2e/front-page.spec.ts`, `tests/unit/reel-audio.test.ts`).
- `e4-intro-controls` the intro video keeps its native controls, with script on or off, and is one stop in the keyboard walk and shows a white focus ring inside its frame; no custom play or sound button sits over it (`tests/e2e/front-page.spec.ts`, `tests/e2e/accessibility.spec.ts`).
- `e4-hero-faces` at 402 wide (`devices['iPhone 17']`) the title block sits in the lower half and both dancers' faces stay clear of the title and the dark scrim.
- `e4-contact-tall` on a tall viewport the Contact block still finishes its rise, because the rise start is clamped to the end of the page.
- `e4-contrast` the text over the hero video, the pill and the What to expect plate pass contrast on a frozen page (`?freeze=hero-parallax:0`), measured on the text's own line boxes (`tests/e2e/accessibility.spec.ts`, text over video).
- `e4-laptop` at 1280x640 and 1512x830 (and 1366x660, 1470x800, 1440x900, 1728x990 by eye) nothing scrolls sideways; the band is a two-column composition (today's price in big type, date, Buy now on the left, a fact list on the right); the intro video and "The workshop" copy sit side by side; What to expect shows all six headings in one plate with the active row lit; the footer is one row with policy links left and Contact us right (`tests/e2e/laptop-layout.spec.ts`, `tests/e2e/motion.spec.ts`, `tests/e2e/expect-cards.spec.ts`).
- `e4-price-today` the band opens with the price the buyer pays today (`price-today`), equal to the price in the pill and to the checkout tier; the standard price and early-bird sentence are secondary lines (`tests/e2e/front-page.spec.ts`).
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

## Laptop journey

- Open `/` at 1280x640. Scroll: price and Buy now are in the first two screens; the video sits left of "The workshop"; What to expect holds for about 1.2 window heights and lights one row at a time; the footer is a single row.
- Repeat at 1512x830. `node scripts/filmstrip.mjs` writes a 1280-wide sheet next to the 402 and 1440 ones.

## Gotchas

- Playwright's WebKit logs `Button failed to load ... placard` for any `<video>`. `tests/e2e/security-headers.spec.ts` ignores that one message, and `fixtures.ts` treats a `blob:` URL of the page's own origin as local.
- The intro video is 8.5 MB with its soundtrack (over the 1 MB budget) and `preload="none"`. See `docs/decisions/media.md`.
- A frozen scene pauses GSAP's global timeline. Scenes that play once (`rise-*`) rest at 1 when another scene is held.
