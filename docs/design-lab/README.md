# Hero lab

Task 3.1 built A, B and C on stock footage. Task 3.1b rebuilt B and added D on the teacher's own reel. The code in `lab/` is a throwaway. Nothing in it ships.

Run it: `cd lab && npm install && npm run dev`, then open http://127.0.0.1:5199. `LAB_REEL_DIR` in `lab/.env` (copy `lab/.env.example`) points at the encoded loops. `npm run build` writes every page, and the loops and posters, to `lab/dist/`. Add `?freeze=0.5` to a variant to hold the scrolled scene at 50%.

The reel shows real people. The raw file, the encoded loops and their posters stay out of git. `docs/decisions/hosting.md` says nothing about video formats, so the loops are H.264 plus AV1, in `~/dev/workshop-fleet/media/encoded/`, made by `lab/tools/encode-reel.sh`. The shot list is `reel-shots.md`.

Facts come from the board note of 2026-12-12: Saturday 23 January 2027, 12 to 4pm, Playground LA, 50 places. They are typed into the lab pages only. The real site derives them from the content file.

Phone means Playwright's `iPhone 17` profile (402x681 visible, DPR 3), as AGENTS.md rule 12 requires. File names and table headings that say 390 mean that profile. Hand-typed 390x844 hid the hosts' faces under the title in the first build of this task, so the phone layouts of B and D were redone.

Filmstrips: `filmstrip-<variant>-<width>.jpg`. Each shows the hero and four scroll positions in the kinetic scene. B and D were re-shot on the reel. A and C are unchanged.

## A. Stacked Poster

Idea. Type alone carries it. Three stacked words at 16% to 26% of the width at 1440 and 22% to 38% at 390, leading 0.74, with HEELS skewed in signal red.
The scene changes the flat colour field per item (ink, signal, paper, ink, signal, ink).

- Cost. No footage. Transform and mask motion only.
- Risk on phones. Lowest of the three.
- Weakness. Without footage it says little about the class itself.

## B. Poster over film (rebuilt on the reel)

Idea. Same loud type over the footage. HEELS is a paper panel with the word cut out, so the film shows through the letters (`mix-blend-mode: screen`). The hero is the 4 s hosts loop, in colour. The scene keeps a loop behind a dark layer.
On a phone the title sits on ink at the top and the loop starts under HEELS, so the hosts' faces sit between the title and the meta lines. The scroll scene crops the loop to the lower frame at native size. At 1440 the hero is three columns of 480 px, each started at a different point of the loop, so the 720 px clip is never scaled up.

- Cost. Two videos on screen at 390, four at 1440.
- Risk on phones. First build ran at 32 fps under throttle, see Measured. It now runs at 56 fps. The cut-out word is the weakest text: the film under the letters sets its contrast, and the worst frame at 1440 is 3.8 against 3.0 needed.
- Weakness. The cut-out hides the footage that sells the class behind the word that names it. The title never reads better than the film allows.

## D. Marquee (new)

Idea. Take the look from the footage and give the portrait clip a portrait window. Colour fields and bulb rows come from the studio. Words sit on solid chips, so the film never decides contrast.
On a phone the hero is three rows: the title chips, a band of the hero loop framed on the hosts' faces, and the meta lines. At 1440 the clip is a 9:16 panel at the right edge, at most 506 px wide for a 900 px tall window and capped at its 720 px, and the title sits on a flat magenta field at the left. The scene is a field that changes colour per item (six items, four colours) next to a window of film. At 390 the window crops to the dancers' legs and heels.

Palette, sampled with k-means on 90x160 frames at 12 fps.

- Wall magenta `#C03978`. Largest cluster of the floor loop (50 to 55.5 s), 36% of pixels.
- Wine `#89213B`. Shadowed wall, same window, 19%.
- Night `#1B111C`. Black outfits, same window, 12%.
- Glow `#FAADB4`. Lit bulbs on the sign, the 69 to 74.8 s window (not a shipped loop), 7%.
- Hot `#E75884`. The red-lit wall in that window, 20%.
- Bulb `#FFF9F2`. Median of the brightest 0.3% of pixels in the same window.

Type is Anton in bulb on wine, night or magenta, and in night on glow or hot. Contrast of each pair, computed: bulb on wall 4.9, bulb on wine 8.6, bulb on night 17.6, night on glow 10.2, night on hot 5.4. Night on wall is 3.6 and is not used.
The bulb row (a line of dots) repeats the sign. The first lab's scene was plain words on black. D uses all five recurring moves from the survey: one idea per screen, display type at 21% to 38% of the width at 390, a flat colour field that changes per item, footage beside the type, and a buy control that stays in reach on a phone.

- Cost. Three videos, the two scene loops load on scroll.
- Risk on phones. Lowest of the footage variants, see Measured.
- Weakness. The portrait panel at 1440 leaves the page about 65% flat colour. It is honest about the footage and it is quieter than a full-bleed film.

## C. Ticket

Idea tested. Does leading with the offer sell better than leading with a name? The price is the display type, a ticket stub whose number counts from 65 down to 50.
The scene shows one giant numeral per item, rolling from 01 to 06.

- Cost. No footage. Number tween and the same scene motion.
- Risk on phones. Low. The ticket needs the early bird deadline to stay true. After 1 January the content file must supply the 65 price, and the animation is wrong.
- Weakness. It sells the price before the class, and the title is secondary.

## Measured

Rig. Playwright's headless Chromium, no GPU, CPU throttled 4x, a scripted 9 s scroll through the whole page, frame times from `requestAnimationFrame`, three runs per cell, run on the built pages. Scripts are in `lab/tools/measure/`. The decision before running: a variant that falls under 50 fps median, or a hero loop over 1.5 MB, is rebuilt before it is shown.

| | Phone fps (3 runs) | 1440 fps (3 runs) | Layout shift | Dropped video frames per video |
| --- | --- | --- | --- | --- |
| B | 56.5, 56.3, 56.3 | 53.4, 53.7, 53.7 | 0 to 0.00006 | 0 to 7 |
| D | 56.9, 56.9, 57.1 | 57.2, 57.2, 57.3 | 0 to 0.00004 | 2 |

- The spread between runs is 0.3 fps or less. An earlier D run at the hand-typed 390x844 read 40.8 once and 55.7 to 55.8 in eleven others, which was noise. The 3.6 fps gap between B and D at 1440 is real. B at 1440 plays three copies of the hero loop plus the scene loop.
- 56 to 57 fps is the ceiling of this rig, not 60. The scripted scroll does its own work each frame, and the throttle applies to it too. A and C measured 60.0 in the first lab with another scroll script, so compare B and D only to each other.
- The first build of B ran at 32 fps. Limiter, found by switching parts off one at a time at 390: a CSS `filter` on the full-screen video plus a scroll-scrubbed `scale` on it. Each alone left B at 33 fps. Both off gave 56.2. The blend mode on HEELS did not matter. B now darkens the film with a plain overlay and does not scale it. Without a GPU this is software compositing, so a phone may behave differently.
- Every video that had started was playing in each run (`currentTime` advanced, 0 to 7 dropped frames), so the numbers include the decode.

Bytes for the hero on a phone (DPR 3, built pages, cache off, first 7 s, no scroll, no errors).

| | Page total, AV1 | Page total, H.264 | Hero loop file |
| --- | --- | --- | --- |
| B | 782 KB | 918 KB | 548 KB AV1, 684 KB H.264 |
| D | 840 KB | 976 KB | 548 KB AV1, 684 KB H.264 |

The totals include the script, fonts and three posters. Scene loops (about 1.0 to 1.15 MB each) load when the scene is 25% into the screen. B's extra columns at 1440 are not fetched at 390.

Loop files, 720x1280, no audio, H.264 CRF 27 and AV1 CRF 36.

| Loop | Length | H.264 | AV1 |
| --- | --- | --- | --- |
| hero | 4.0 s | 683 KB | 548 KB |
| floor | 5.5 s | 1152 KB | 1040 KB |
| low | 5.5 s | 1141 KB | 1034 KB |

Legibility. For each of ten frames evenly spaced through the hero loop, on a phone and at 1440, four screenshots: the page, the page with the text transparent (the backdrop), the page with the video hidden, and the same with the text transparent. The difference of the last two is the glyph mask. Each glyph pixel's contrast is its colour against the backdrop pixel behind it, by the WCAG formula. The number is the worst frame's 5th percentile glyph pixel. Titles need 3.0 (large text). The meta lines and the buy control need 4.5.

| | Title | HEELS cut-out | Meta lines | Buy control |
| --- | --- | --- | --- | --- |
| B on a phone | 7.73 | 9.23 | 5.46 | 5.11 |
| B at 1440 | 4.69 | 3.77 | 8.89 | 5.11 |
| D on a phone | 8.57 | (none) | 9.08 | 14.14 |
| D at 1440 | 8.57 | (none) | 8.67 | 14.14 |

All pass. B's cut-out passes by 0.8 at 1440. Every contrast number comes from sampled frames of one 4 s loop, not from every frame. The first version of this test dropped glyph pixels that were close to the backdrop colour and so read too high (13.4 for the cut-out). It now takes the glyph shape from a render with no video.

Phone first screens, WebKit with Playwright's `iPhone 17` (402x681), `iPhone SE (3rd gen)` (375x667) and `iPhone 17` cut to 600 px tall: in B and D the last meta line (the venue) ends 26 to 35 px above the buy bar, nothing scrolls sideways, and the hero loop plays. At 600 px the title and meta cover most of the footage. `lab/tools/measure/devices.mjs` runs it.

JavaScript off and `prefers-reduced-motion: reduce`, B and D on a phone (hand-typed 390x844 and 1440 for this one check): the three title words, all six items and the buy link `#buy` are visible, every video shows its poster and none plays.

The buy control is a fixed bar on phones and a fixed pill from 900 px up. It is a dead link here.

## Comparison

| | A Stacked Poster | B Poster over film | C Ticket | D Marquee |
| --- | --- | --- | --- | --- |
| Needs footage | no | yes | no | yes |
| Takes its colour from | the plan | the footage | the plan | the footage |
| 1440 with a 720 px clip | n/a | three narrow columns | n/a | one panel, never scaled |
| Weakest text contrast | not measured | 3.8 (needs 3.0) | not measured | 8.6 |
| fps under throttle | 60 | 53 to 56 | 60 | 57 |
| Hero bytes on a phone | none | 782 KB | none | 840 KB |

## Recommendation

Pick D as the base. It is the only variant that takes its colour from the footage, it shows the clip at its own size on a desktop, its text holds with a large margin on every sampled frame, and it costs as little as B after B's fix.
Keep the early bird price as a large number in the hero, as C showed. Keep A as the fallback if the owner will not show the sign. Drop B: the cut-out word has the thinnest contrast margin and hides the footage behind the word that names the class.

Two things need the owner. First, the studio's marquee sign reads on screen in both scroll loops and partly in the hero loop, and no 4 s window of the reel avoids it. If it must go, the options are a crop that gives up the upper half of the frame (about a 2x upscale) or a new clip. Second, the page uses the dancers' faces. The owner said every dancer agreed.
