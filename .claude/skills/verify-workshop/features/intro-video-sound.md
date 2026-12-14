---
summary: Covers the intro video playing with sound on the visitor's first press of play, with no custom sound or play button and the native controls kept.
---

# Intro video sound

## Sub-features

- `sound-unmuted-start` the intro video (`[data-intro] video`, `data-testid="intro-video"`) loads with `muted` false, `volume` above 0 and `paused` true, even when scrolled into view.
- `sound-first-press` one press on the native play control starts it with sound: `paused` false, `muted` false.
- `sound-no-custom-button` no button named sound or play sits over the video; the native `controls` attribute is present with script on and off.
- `sound-loops-silent` the hero and floor loops stay muted with no control.

## How to get to it (user POV)

- A visitor scrolls to the intro video and presses play. It plays with sound. They mute with the browser's own control. The page never makes sound without a press.

## Driving it with Playwright

Build profiles from `.claude/skills/verify-workshop/profiles.mjs` (`buildProfiles`, `ENGINES`), never a typed size. Use `desktop-chromium-1440` and `phone-iphone-17` (WebKit).

- **Steps.** Open `/`, scroll the video into view, read `muted`, `volume`, `paused`. Click once on the page, call `video.play()`, read again. Then open with `javaScriptEnabled: false` and read the `controls` attribute.
- The spec `tests/e2e/front-page.spec.ts` ("the intro video sound") asserts the same.

## Gotchas

- A headless browser cannot hear: this checks the state, not the audio.
- Headless WebKit may have no decoder for the clip and log a load failure for the controls. That is noise.
