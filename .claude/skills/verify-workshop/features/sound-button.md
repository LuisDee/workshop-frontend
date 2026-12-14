---
summary: Covers the Sound on / Sound off button under the intro video on the PR 81 page, with the video muted until it is pressed, from the keyboard and on phones. Not on `main` yet.
---

# Sound button

This feature lives on the PR 81 page (the sandbox preview, `https://sandbox-workshop-frontend.luisdeburnaybastos.workers.dev/`) and is not on `main` yet. A local build of `main` at `f9f5250` has no `[data-sound]` element. Rerun the journey when PR 81 merges and drop this paragraph.

## Sub-features

- `sound-muted-start` the intro video (`[data-intro] video`, `data-testid="intro-video"`) loads with `muted` and the button reads `Sound on` with `aria-pressed="false"`.
- `sound-toggle` pressing the button unmutes the video, the label becomes `Sound off` and `aria-pressed` becomes `true`. Pressing again mutes it and restores the first state.
- `sound-keyboard` the button is a real `<button type="button">`: it takes focus and Enter and Space both toggle it.
- `sound-no-js` the button carries `hidden` in the HTML and a script shows it, so with JavaScript off it is not shown and the video stays muted.
- `sound-target` the button is 106 by 44 px, above the 24 px target floor.

## How to get to it (user POV)

- A visitor scrolls to the intro video, sees the pill beside the play button and taps `Sound on` to hear it. The page never plays sound on its own.

## Driving it with Playwright (scratch script)

Preconditions: network access to the preview. No spec exists yet, so the journey is a short script that builds its profiles from `.claude/skills/verify-workshop/profiles.mjs` (`buildProfiles`, `ENGINES`), never a typed size.

- **Profiles.** `desktop-chromium-1440` and `phone-iphone-17` (WebKit).
- **Steps.** Open the preview. Read `[data-sound]` (`hidden`, text, `aria-pressed`) and `[data-intro] video` `.muted`. Focus the button, press Enter, wait 500 ms, read again. Press Space, wait 500 ms, read again. Then open the page with `javaScriptEnabled: false` and read the button.
- Wait before reading. The label and `aria-pressed` change on the video's `volumechange` event, which arrives a tick after `muted` flips. An immediate read sees the old label.

Evidence: 2026-12-13 (task 7.8), sandbox preview, both profiles. Start: visible, `Sound on`, `aria-pressed=false`, muted true. After Enter: `Sound off`, `aria-pressed=true`, muted false. After Space: `Sound on`, `aria-pressed=false`, muted true. Focus landed on the button. Button box 106.7 by 44 px on both. JavaScript off: button `hidden`, muted true. Script exit 0. No screenshot kept.

## Gotchas

- Reading state straight after the key press is racy: one run on desktop Chromium read `muted` false with the label still `Sound on`. The 500 ms wait made both profiles agree.
- The same page answers 404 for `/api/availability/beginner-heels-workshop` (the route is on `main`, not on the PR 81 build). It shows in the console and in `drive.mjs`, not in this journey.
- Headless WebKit has no decoder for the clip and logs "Button failed to load" for the video controls. That is noise, not a button fault.
- It tests the control, not the audio: a headless browser cannot hear.
