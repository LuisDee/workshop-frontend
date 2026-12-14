---
summary: Covers the frozen scene, `window.__motion`, reduced motion, JavaScript off and the filmstrips.
---

# Scroll scene

The page has several scroll scenes (`data-scene="<name>"`, listed in `e4-front-page.md`). This file keeps the generic checks, written against `hero-parallax` and `expect`. It was written for the placeholder `sample` scene, which task 3.1g removed. The scene must be readable with JavaScript off and with reduced motion, and it can be frozen at a fixed progress for screenshots (AGENTS.md rules 7 and 8).

## Sub-features

- `scene-freeze` `/?freeze=hero-parallax:1` holds the scene at 100% and reports it in `window.__motion`.
- `scene-unknown` `/?freeze=nope:0.5` raises a page error naming the registered scenes.
- `scene-reduced` with `prefers-reduced-motion: reduce` the steps stay a plain list.
- `scene-nojs` with JavaScript off the headings, steps and buy link are visible.
- `scene-filmstrip` `npm run filmstrip` writes one contact sheet per scene and width.

## How to get to it (user POV)

- Scroll `/` to What to expect.
- Add `?freeze=<scene>:<0..1>` to the URL to hold the scene (a screenshot or review aid, not a visitor route).
- Turn on reduce motion in the operating system.

## Driving it with scene.mjs and the filmstrip script

Preconditions:

- A preview is running from `SKILL.md`, Launch.

- **Frozen, reduced, no JavaScript.** Run `node .claude/skills/verify-workshop/scene.mjs --origin "http://127.0.0.1:$(cat evidence/server.port)" | tee evidence/scene.txt`. Four checks on each of the 8 profiles in `profiles.mjs` (desktop 1440, three iPhones and their in-app cases on WebKit, Galaxy S24 on Chromium), 32 `PASS` lines in all. Each profile checks that `__motion` reports `frozen: sample`, the bar transform is `matrix(0.5, 0, 0, 1, ...)`, the card is `opacity=1 transform=none` under reduced motion after a scroll, and the heading and buy link show with JavaScript off. Exit 0.
- **Filmstrips.** Run `npm run filmstrip`. It builds the site, serves it on a free port and writes `evidence/filmstrips/sample-402.png` (iPhone 17 width) and `evidence/filmstrips/sample-1440.png`, each with tiles at progress 0, 0.25, 0.5, 0.75 and 1. Exit 0, the file paths are printed. Scale a sheet to 1000 px before you look: `sips --resampleWidth 1000 evidence/filmstrips/sample-1440.png --out <scratch>.png`.
- **Repo tests.** `npm run test:e2e -- --project=offline-desktop tests/e2e/motion.spec.ts` runs the same facts (4 tests).

Evidence: `scene.mjs` exit 0 with 32 PASS lines, wrote `evidence/scene.txt`. `npm run filmstrip` exit 0, wrote `evidence/filmstrips/sample-402.png` and `sample-1440.png` (the 1440 sheet viewed at 1000 px: five tiles, the bar grows and the card tilts left to right). `npm run test:e2e -- --project=offline-desktop tests/e2e/motion.spec.ts` exit 0, 4 passed. Run 2026-12-13.

Re-driven 2026-12-13 (task 7.8) on a local build of `main` (`f9f5250`), Node 22.23.4, `OFFLINE=true`: `scene.mjs --origin http://127.0.0.1:4388` exit 0, 32 `PASS`, no `FAIL`. `npm run test:e2e -- tests/e2e/motion.spec.ts` exit 0, 4 passed on `offline-desktop` and 4 on `phone-iphone-17`. `npm run filmstrip` was not rerun. Table: `docs/evidence/7.8/README.md`.

## Gotchas

- `evidence/filmstrips/sample-390.png` is a stale file from before the iPhone 17 sheet (402 px) replaced it. Ignore it.
- `npm run filmstrip` builds and serves on its own port. It does not use your preview, so it works with none running.
- The frozen scene pauses the global GSAP timeline. A screenshot after `?freeze=` is stable, a live scroll screenshot is not.
- Freezing an unknown scene is a deliberate page error. Do not count it as a failed run.
