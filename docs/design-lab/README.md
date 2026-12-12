# Hero lab

Task 3.1. Three heroes for the Beginner Heels Workshop. The code in `lab/` is a throwaway. Nothing in it ships.

Run it: `cd lab && npm install && npm run dev`, then open http://127.0.0.1:5199. The clip path is read from `lab/.env` (copy `lab/.env.example`). Without the clip, variant B shows the still from `media/stills/`. Add `?freeze=0.5` to a variant to hold the scrolled scene at 50%.

Facts come from the board note of 2026-12-12: Saturday 23 January 2027, 12 to 4pm, Playground LA, 50 places. They are typed into the lab pages only. The real site derives them from the content file.

Filmstrips: `filmstrip-<variant>-<width>.jpg`. Each shows the hero and four scroll positions in the kinetic scene.

## A. Stacked Poster

Idea. Type alone carries it. Three stacked words at 16% to 26% of the width at 1440 and 22% to 38% at 390, leading 0.74, with HEELS skewed in signal red.
The scene changes the flat colour field per item (ink, signal, paper, ink, signal, ink).

- Cost. No footage. Transform and mask motion only.
- Risk on phones. Lowest of the three.
- Weakness. Without footage it says little about the class itself.

## B. Poster over film

Idea. Same loud type over the heels clip in black and white. HEELS is a paper panel with the word cut out, so the film shows through the letters (`mix-blend-mode: screen`).
The scene keeps the clip fixed behind a dark scrim.

- Cost. Strong footage. The stand-in clip is dark where HEELS sits, so the cut-out word reads as black and the film barely shows through it. The 1080p clip needs a 720p transcode under 2 MB for phones.
- Risk on phones. A full-screen video with a blend layer. It held 60 fps in the test below, on a machine with no GPU.
- Weakness. Quality depends on footage the teacher has not yet sent.

## C. Ticket

Idea tested. Does leading with the offer sell better than leading with a name? The price is the display type, a ticket stub whose number counts from 65 down to 50.
The scene shows one giant numeral per item, rolling from 01 to 06.

- Cost. No footage. Number tween and the same scene motion.
- Risk on phones. Low. The ticket needs the early bird deadline to stay true. After 1 January the content file must supply the 65 price, and the animation is wrong.
- Weakness. It sells the price before the class, and the title is secondary.

## Measured

All three variants, 390 and 1440, headless Chromium at 4x CPU throttle, a 9 s scripted scroll through the scene, frame times from `requestAnimationFrame`:

- 60.0 fps, 540 frames, p95 16.8 ms, longest frame 16.8 ms, no frame over 20 ms.
- Layout shift 0 after load and during the scroll.
- This is not a DevTools trace and the browser had no GPU. A phone GPU decides the video cost in B.
- JavaScript off and `prefers-reduced-motion: reduce`: the title, all six items and the buy link `#buy` are visible. In B the video pauses under reduced motion.

The first build pinned the scene with ScrollTrigger `pin` and measured a layout shift of 1.0 at pin start and end. It now uses a CSS `position: sticky` track, which measured 0.

The buy control is a fixed bar on phones and a fixed pill from 900 px up in all three. It is a dead link here.

## Recommendation

Pick A as the base. It is loud with no footage, it is the cheapest on phones, and the survey favoured it.
Take one idea from C into A: show the early bird price as a large number in the hero, because it is the one fact a buyer needs before the scroll.
Keep B as the upgrade for when the teacher's own footage arrives. Use the clip in one scene, not the hero, as the survey advised.
