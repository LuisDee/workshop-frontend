# Hero lab

Task 3.1 built A, B and C on stock footage. Task 3.1b rebuilt B and added D on the teacher's own reel. Task 3.1c reworked B and D after the owner's first look on a real phone. Task 3.1d adds E1, E2 and E3, three whole-page mock-ups of the teacher's own drawing. The code in `lab/` is a throwaway. Nothing in it ships.

C (Ticket) was dropped at the owner's request in task 3.1c.

Run it: `cd lab && npm install && npm run dev`, then open http://127.0.0.1:5199. `LAB_REEL_DIR` in `lab/.env` (copy `lab/.env.example`) points at the encoded loops. `npm run build` writes every page, and the loops and posters, to `lab/dist/`. Add `?freeze=0.5` to a variant to hold the scrolled scene at 50%. Every page shows the commit and the time of its build in the small chip at the top left (a `+` after the commit means uncommitted changes), so a stale copy is easy to spot. `?arr=1` to `?arr=4` (or the keys 1 to 4) switch D's phone hero between the four arrangements. `?safe=100` adds 100 px of bottom safe area, as the owner's in-app browser does.

The reel shows real people. The raw file, the encoded loops and their posters stay out of git. `docs/decisions/hosting.md` says nothing about video formats, so the loops are H.264 plus AV1, in `~/dev/workshop-fleet/media/encoded/`, made by `lab/tools/encode-reel.sh`. The shot list is `reel-shots.md`.

Facts come from the board note of 2026-12-12: Saturday 23 January 2027, 12 to 4pm, Playground LA, 50 places. They are typed into the lab pages only. The real site derives them from the content file.

Phone means a Playwright device profile on WebKit, as AGENTS.md rule 12 requires: `iPhone 17` (402x681), `iPhone 13` (390x664, Safari with both bars), `iPhone 13` cut to 600 tall, `iPhone SE (3rd gen)` (375x667) and `iPhone 17 Pro Max` (440x763). File names and table headings that say 390 mean the `iPhone 17` profile. The owner's phone shows less than any of them. His in-app browser puts about 100 px of safe area under the buy bar, so `?safe=100` is tested too.

Filmstrips: `filmstrip-<variant>-<width>.jpg`. Each shows the hero and four scroll positions in the kinetic scene. All three were regenerated from the code of task 3.1c.

## A. Stacked Poster

Idea. Type alone carries it. Three stacked words at 16% to 26% of the width at 1440 and 22% to 38% at 390, leading 0.74, with HEELS skewed in signal red.
The scene changes the flat colour field per item (ink, signal, paper, ink, signal, ink).

- Cost. No footage. Transform and mask motion only.
- Risk on phones. Lowest of the three.
- Weakness. Without footage it says little about the class itself.

## B. Poster over film (rebuilt on the reel, reworked in 3.1c)

Idea. Same loud type over the footage. HEELS is a paper panel with the word cut out, so the film shows through the letters (`mix-blend-mode: screen`). The hero is the 4 s hosts loop, in colour. The scene keeps a loop behind a dark layer.
On a phone BEGINNER sits on the ceiling above the hosts' faces. The HEELS cut-out and WORKSHOP sit over their hips, so the cut-out shows the dancers moving through the letters. The scroll scene puts the group in the upper half and the title in the lower half, over a dark gradient. At 1440 the hero is three columns of 480 px, each started at a different point of the loop, with BEGINNER above the faces and HEELS and WORKSHOP below. The scene is a 576 px window as tall as the screen, and the title sits under the faces.

- Cost. Two videos on screen at 390, four at 1440.
- Risk on phones. Fine under throttle, see Measured. The cut-out word is the weakest text: the film under the letters sets its contrast, and the worst frame on a phone is 4.2 against 3.0 needed. On the dark frames the letter L is hard to read.
- Weakness. The cut-out hides the footage that sells the class behind the word that names it. The title never reads better than the film allows.

## D. Marquee (new)

Idea. Take the look from the footage and give the portrait clip a portrait window. Colour fields and bulb rows come from the studio. Words sit on solid chips, so the film never decides contrast.
On a phone the hero loop fills the screen behind the title. BEGINNER and HEELS sit on the ceiling, the hosts' faces stay clear in the middle, and WORKSHOP sits over their hips, above the meta lines (arrangement 4, chosen in 3.1c). At 1440 the clip is a 9:16 panel at the right edge, at most 506 px wide for a 900 px tall window and capped at its 720 px, and the title sits on a flat magenta field at the left. The scene is a field that changes colour per item (six items, four colours) next to a window of film. On a phone the window is the upper half of the screen and shows the dancers from the top of their heads to the waist. At 1440 the window is as tall as the screen and shows them head to toe.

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

## Measured

Rig. Playwright's headless Chromium, no GPU, CPU throttled 4x, a scripted 9 s scroll through the whole page, frame times from `requestAnimationFrame`, three runs per cell, run on the built pages. Scripts are in `lab/tools/measure/`. The decision before running: a variant that falls under 50 fps median, or a hero loop over 1.5 MB, is rebuilt before it is shown.

| | Phone fps (3 runs) | 1440 fps (3 runs) | Layout shift | Dropped video frames per video |
| --- | --- | --- | --- | --- |
| B | 56.6, 56.7, 56.6 | 53.0, 53.0, 53.0 | 0 to 0.00006 | 2 to 4 |
| D | 57.8, 57.7, 57.7 | 57.3, 57.6, 57.3 | 0 to 0.00006 | 2 to 3 |

- The spread between runs is 0.1 fps or less. An earlier D run at the hand-typed 390x844 read 40.8 once and 55.7 to 55.8 in eleven others, which was noise. The 4 fps gap between B and D at 1440 is real. B at 1440 plays three copies of the hero loop plus the scene loop.
- 56 to 57 fps is the ceiling of this rig, not 60. The scripted scroll does its own work each frame, and the throttle applies to it too. A and C measured 60.0 in the first lab with another scroll script, so compare B and D only to each other.
- The first build of B ran at 32 fps. Limiter, found by switching parts off one at a time at 390: a CSS `filter` on the full-screen video plus a scroll-scrubbed `scale` on it. Each alone left B at 33 fps. Both off gave 56.2. The blend mode on HEELS did not matter. B now darkens the film with a plain overlay and does not scale it. Without a GPU this is software compositing, so a phone may behave differently.
- Every video that had started was playing in each run (`currentTime` advanced, 0 to 7 dropped frames), so the numbers include the decode.

Bytes for the hero on a phone (DPR 3, built pages, cache off, first 7 s, no scroll, no errors).

| | Page total, AV1 | Page total, H.264 | Hero loop file |
| --- | --- | --- | --- |
| B | 785 KB | 921 KB | 548 KB AV1, 684 KB H.264 |
| D | 843 KB | 979 KB | 548 KB AV1, 684 KB H.264 |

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
| B on a phone | 5.29 | 4.16 | 10.58 | 5.11 |
| B at 1440 | 5.67 | 4.98 | 11.46 | 5.11 |
| D on a phone | 8.51 | (none) | 9.08 | 14.14 |
| D at 1440 | 8.57 | (none) | 8.67 | 14.14 |

All pass. B's cut-out passes by 1.2 on a phone, the thinnest margin. Every contrast number comes from sampled frames of one 4 s loop, not from every frame. The first version of this test dropped glyph pixels that were close to the backdrop colour and so read too high (13.4 for the cut-out). It now takes the glyph shape from a render with no video.

Phone checks, 3.1c. `lab/tools/measure/faces-all.sh` runs the whole matrix on WebKit device profiles (the five phones above, plus 1440 on Chromium) at safe areas 0, 34 and 100 px. For every loop moment it maps the loop's face band to screen pixels and fails when type, a chip, the meta block, the rail, the label or the buy bar covers it. It also fails when text leaves the screen sideways or sits under the buy bar, when the marquee strip is under the buy bar, when letters are still moving at the resting point of an item, and when HEELS is under 1.15 times the scene titles. `clip.mjs` repeats the sideways and clipped-box checks with JavaScript off and with reduced motion. Result on the final code: see "Result" under "Phone first look" below.

The numbers above come from the dev server, where `perf.mjs` ran, and from the built pages for bytes and for JavaScript off. JavaScript off and `prefers-reduced-motion: reduce`, B and D on `iPhone 13` and at 1440: the three title words, all six items and the buy link `#buy` are visible, every video shows its poster and none plays. This check found a clip the first two rounds missed. In the layouts that do not pin, the titles were 17vw beside their number, so CHOREOGRAPHY and FOUNDATIONS AND TECHNIQUE ran 20 to 45 px past the right edge on every phone. They are now 15vw with the number above, as when pinned.

The buy control is a fixed bar on phones and a fixed pill from 900 px up. It is a dead link here.

## Comparison

| | A Stacked Poster | B Poster over film | D Marquee |
| --- | --- | --- | --- |
| Needs footage | no | yes | yes |
| Takes its colour from | the plan | the footage | the footage |
| 1440 with a 720 px clip | n/a | three columns, scaled down | one panel, scaled down |
| Weakest text contrast | not measured | 4.2 (needs 3.0) | 8.5 |
| fps under throttle | 60 | 53 to 57 | 57 to 58 |
| Hero bytes on a phone | none | 785 KB | 843 KB |
| Faces clear on a phone, hero and scene | n/a | yes | yes |

## Phone first look (task 3.1c)

What the owner saw on his iPhone at 22:52, in the in-app browser: in D the title covered the top 55% of the first screen and the footage showed torsos, the scroll scene showed legs and floor, the third line of ACROSS THE FLOOR PROGRESSIONS was cut off, and the marquee strip sat half under the buy bar. His visible area was much shorter than 844 px. He asked to drop C and to see the people in D.

Causes, each checked against the first build.

- The title was sized by the screen width, not by the room the footage leaves. On the owner's phone it took 55% of the first screen.
- The scene windows used a bottom-aligned crop of the clip, which is legs by construction.
- The scene titles rested mid-animation. Each item took 1.9 of its 3 timeline units to enter and held for 0.3, so a scroll that stopped almost anywhere showed letters still rising out of their masks. That is the cut-off line. The entrance now takes 1.2 units and the hold is 0.8.
- The hero was `100svh - 76px` and ignored the safe area, so the strip under it landed behind the bar. It is now `100svh - buy bar - strip`, and the bar height follows `env(safe-area-inset-bottom)`.

Method. The faces of both hosts sit in a band of each loop's frame (hero 29% to 55% of the frame height, floor and low 30% to 58%, measured on frames every 0.5 s). On a phone the frame is as wide as the screen, so the band is about 46 vw tall. Each layout puts the top of the band at a known pixel (`--fy`), puts words only above or below it, and sizes the words from the room that is left (`--z`, from `100svh`, the bar, the strip and the meta block). `faces.mjs` then proves it on the rendered page.

Four arrangements of the D hero, each at three moments of the loop (0.3 s, 2.0 s, 3.5 s).

1. Lower third. The whole title on the floor under the faces.
2. Short block above. The whole title on the ceiling, smaller, faces under it.
3. HEELS alone overlaps. BEGINNER small on the ceiling, HEELS huge over the hips, WORKSHOP small under it.
4. Split around the faces. BEGINNER and HEELS above, WORKSHOP below.

At 390x664 (`iPhone 13`), columns 1 to 4, rows are the three moments:

![D hero arrangements at 390x664](d-hero-arrangements-664.jpg)

At 390x600:

![D hero arrangements at 390x600](d-hero-arrangements-600.jpg)

Chosen by looking: 4. It shows both faces and both torsos at every moment and at both heights, and HEELS is still the biggest thing on the page (112 px against 59 px for the scene titles at 664). Arrangement 3 is the loudest and is a good poster, but HEELS hides the torsos and the hands the hosts use to say hello. Arrangement 1 hides the bodies under three words, and 2 shrinks the title to about 40% of the screen width. The losers stay behind `?arr=`.

B on a phone uses the same method with its own arrangement: BEGINNER above the faces, the HEELS cut-out and WORKSHOP over the hips, so the dancers move through the letters.

Scroll scenes. Phone, D: the window is the upper half of the visible area and the frame sits so that the faces start 40 px under its top edge, which shows heads to waists. B: the loop is bottom-aligned in the upper part of the screen and the title is anchored under it, over a gradient. Desktop, D: a window as tall as the screen at most 720 px wide, loop scaled to fit (never up, up to a 1280 px tall window). B: a 576 px window as tall as the screen, title under the faces. The `floor` loop was cut again, 53.0 to 58.5 s, because the old window opened with 1.5 s of the group's backs.

The studio's sign. It stays in the background, partly hidden behind the dancers, and the people are never cropped out to hide it. Loops where it can be read: `hero` (the upper half, behind the hosts), `floor` (all of it, behind the dancers) and `low` (all of it). Every shipped loop shows it.

Heights. Tested at 664 (Safari with both bars), 681, 600, 667 and 763, with the bottom safe area at 0, 34 and 100 px. The first screen holds the title, both faces, the meta lines, the strip and the buy bar in all of them. It does not at 600 px with 100 px of safe area (438 px left for everything): HEELS would fall to 30 px. That combination is not a phone. The owner's browser is closer to 812 px with 100.

Result. Final code, `faces-all.sh`: 240 checks, 0 failures. D hero 36, D scene 72, B hero 36, B scene 72 (face band clear, nothing sideways or under the bar, strip clear, letters at rest, HEELS the biggest word), and 24 clip checks with JavaScript off and with reduced motion. The 72-check scene runs cover all six items on every profile and at 1440.

Open.

- A WebKit page closed in the middle of `strip.mjs` for B when the same page navigated to `?freeze=0` after playing the hero. It did not reproduce in `faces.mjs`, which loads the frozen page directly. B and D filmstrips were therefore built from the `faces.mjs` screenshots. A's were built by `strip.mjs`.
- B's cut-out stays the weakest word on the page. The L of HEELS is hard to read on the darkest frames.
- Contrast was measured on the 4 s hero loop, not the scenes. The scene titles on B sit on a dark gradient and were not measured.

## Recommendation

Pick D as the base. It is the only variant that takes its colour from the footage, it shows the clip scaled down and never up on a desktop, its text holds with a large margin on every sampled frame, and it costs as little as B. B is ready to show next to it, with its known weakness, the cut-out word.
Keep the early bird price as a large number in the hero. Keep A as the fallback if the owner will not show the sign.

Two things need the owner. First, the studio's marquee sign reads on screen in all three loops, and no window of the reel avoids it while keeping the dancers. The owner accepts it partly visible in the background. Second, the page uses the dancers' faces. The owner said every dancer agreed.

## E1 to E3. The teacher's drawing (task 3.1d)

The teacher drew the page she wants, top to bottom, in three hand-drawn sheets. The owner chooses between these three with her. The pages are `lab/e1.html`, `e2.html` and `e3.html`, built from `lab/src/e.css`, `e.js` and one stylesheet each. They are throwaway, like the rest of the lab.

All three have her six parts in her order. The hero loop plays behind the title and moves slower than the page on scroll. Three cards come next, then a lilac band with a glass BUY NOW, a clock with 12pm - 4pm and a calendar with 23rd Jan 2027. After the band come the intro video in a rounded frame, a text block, and "Contact us" with an email link and the Steph and Deja pills. Colours are lilac, black, white and silver chrome. The price ($50 early bird until 1 January, then $65) and the venue sit by the big buy button.

| | E1 as drawn | E2 faces first | E3 chrome and glass |
| --- | --- | --- | --- |
| Hero | Title centred over the full-bleed loop | Full-bleed loop, title on a frosted panel low in the frame | The loop in a chrome-rimmed window, chrome title straddling its lower edge |
| Cards | Three across, glass over lilac shapes | A row you swipe, glass over the floor loop | Glass slabs that stack as you scroll, over the floor loop |
| Band | Lilac with parallax stripes, glass button | Same as E1 | Deep lilac with silver spheres, glass orb button |
| Footage | As shot by default | As shot by default | Tinted lilac by default |

E3 goes further than the drawing in one way. It keeps type off the faces by putting the hosts in a window, and it gives her palette a material (chrome type, glass slabs, a glass orb), where the drawing only names the colours.

### Choices made without the owner

- The buy link is `https://buy.stripe.com/lab-placeholder` and the email is `hello@example.com`. Both are placeholders.
- A small glass buy button stays on screen on a phone after the hero, and on every page it hides only while the big band button is fully on screen. Each page says so in its lab note. On a desktop it sits at the top right.
- The intro frame is portrait, 9:16, because the reel is portrait. The sketch drew a landscape box. The video is the whole 75 s reel as one H.264 file, 540x960, 7.6 MB, no audio track, with a poster of its first frame (37 kB). Both were made by the 4.1 renderer (`scripts/video` on `origin/main`) with its phone H.264 row and phone poster row, CRF 28 and `-q:v 6`. The AV1 rows were not run, because the 75 s encode ran over ten minutes on one thread. The page uses `preload="none"`, so nothing downloads until the visitor presses play, and the native controls play it with JavaScript off. The reel's music is not in the file. The file is in `~/dev/workshop-fleet/media/encoded/` with the loops and stays out of git.
- The tint switch (As shot, Lilac) is two radio buttons, so it works with JavaScript off. Lilac is `hue-rotate(-52deg) saturate(0.8)` on the video. It also moves skin tones, which the owner should judge on a real screen.
- Type is Anton and Inter, the lab's fonts. The drawing is handwritten, so the teacher has not chosen type yet.
- The footage is the existing `hero` loop and the `floor` loop. The `floor` loop loads when its section is near the screen.

### Glass on the web this year, and what an iPhone draws

Sources, read through search summaries on 2026-12-13 and not as full pages: the DEV article "Liquid glass on the web, 6 ways to build it with CSS and SVG" (https://dev.to/devyatov/liquid-glass-on-the-web-6-ways-to-build-it-with-css-and-svg-3m07), the Aave write-up "Building glass for the web" (https://aave.com/design/building-glass-for-the-web), WebKit bug 245510, "backdrop-filter: url() does not work on macOS and iOS" (https://bugs.webkit.org/show_bug.cgi?id=245510), and WebKit's own post on backdrop filters (https://webkit.org/blog/3632/introducing-backdrop-filters/).

- The field builds the Apple look in two layers. The base is `backdrop-filter` with a blur and a saturate, a translucent gradient fill, an inner highlight on the top edge and a hairline rim. The upgrade is an SVG displacement map applied through `backdrop-filter: url(#filter)`, which bends the footage at the edge of the glass like a lens.
- The upgrade works in Chromium only. WebKit bug 245510 is the open report for iOS and macOS, and the search summary said patches were posted in July 2026. No source I found says it has shipped. Firefox has no SVG filters in `backdrop-filter` either.
- Safari still needs the `-webkit-backdrop-filter` prefix, and one 2026 write-up advises hardcoded values in the prefixed line, so the lab does that.
- WebKit's post says the effect costs extra rendering passes. A WebKit bug from January 2026 reports a blank page for about 15 s on iOS 26.2 after a change that was later reverted. I could not test iOS 26.2.

So an iPhone gets the base layer and desktop Chrome could get the lens. The three pages use only the base layer, so a visitor from Instagram on an iPhone sees what the owner sees on a Mac. On an iPhone the glass blurs and brightens the footage behind it and has a lit rim. It does not bend the footage. I did not add the lens for Chrome, because it would make the desktop look different from the phone and adds nothing the teacher asked for.

### What was measured

All numbers come from `lab/tools/measure/e-*.mjs`, run on 2026-12-13 on WebKit with `devices['iPhone 17']`, `devices['iPhone SE (3rd gen)']`, iPhone 17 cut to 600 px tall, and Chromium at 1440x900.

- **Faces.** The face band is 29 to 55% of the frame height and 15 to 90% of its width. Share of the band hidden by type, the title panel or the buy button, worst of three loop moments. E1 hides 57% on iPhone 17, 56% on SE, 61% at 600 px tall and 28% at 1440. That is the drawing, centred title included. E2 hides 0% on all three phones and 4% at 1440. E3 hides 0% everywhere. The whole band is on screen in all twelve cases.
- **Buy reachable.** The script scrolled each page in 300 px steps. At every step one buy link is fully on screen, not faded and the link a tap would hit, on all four profiles of all three pages.
- **Nothing clipped.** No page scrolls sideways on any profile and no text box leaves the screen.
- **JavaScript off.** All thirteen parts (date, title, hosts, three cards, big buy button, times, price, intro frame, text, contact heading, email, both pills, small buy button) are visible on all three pages, phone and desktop. The hero shows its poster. The buy link keeps its `href`.
- **Reduced motion.** No parallax layer moves, the hero loop is paused, and every part is visible except the small buy button, which hides while the big one is on screen.
- **Contrast on the worst frame.** 34 text items. For footage text, 24 screenshots of the playing loop about 0.3 s apart, each with every glyph hidden, so the pixels read are the footage after the glass blur and veil. Light text is checked against the 95th percentile luminance behind it. All 34 pass, with a minimum of 3.6 on E3's chrome BUY NOW label, which is large text and needs 3. The smallest margin on small text is 4.7 on E3's slab numbers, which need 4.5. The first run failed on 15 items. The fixes were a darker scrim in E1, a darker panel in E2, a solid white slab number and a glass plate under the times in E3, and a darker small buy button in all three.
- **Frame rate.** Scrolling the whole page in 9 s with the loops playing, three runs per state, iPhone 17 profile on WebKit. This is a Mac's WebKit, not an iPhone's GPU, so the numbers rank the states and do not predict a phone. Every run was 55.4 to 60.4 fps with a 95th percentile frame of 18 to 27 ms. The slowest run was E2 with glass, 55.4 fps and 41 frames over 20 ms. The same page without glass had a run with 19 slow frames. Glass and no glass overlap, and the spread between runs of one state is larger than the gap between states. Nothing here says glass over video is cheap on an iPhone. It says the cost did not show on this machine.

### Recommendation

Take E2 as the base for the real page. It keeps her layout and her six parts, shows both faces on the first screen on every phone height tested, and has the lowest risk of the three. Ask her about E3 next to it. E3 is the only one where lilac, black, white and silver read as a deliberate material, and its window keeps the faces clear as well. If she likes the chrome type and the glass orb, they move into E2 without changing its structure. Keep E1 only to show her what her centred title does on a phone.

Open.

- The frame rate on a real iPhone is not measured. Someone with the phone should open the built pages and scroll them.
- The lilac tint is a CSS filter. A graded lilac file would look better and cost nothing at runtime, but needs new encodes.
- The intro poster is the reel's first frame. A frame with the hosts' faces would sell the video better.
- The intro has an H.264 file only. The real build runs the full 4.1 renditions.
- Filmstrips of the lazy floor loop show whichever frame was playing when the shot was taken. The hero frame is fixed at 2.0 s.

## E4. Her layout with What to expect and the motion of A, B and D (task 3.1e)

The teacher saw A, B and D and said she loves the "What to expect" section and the animations and parallax scrolling. E1 to E3 had neither. `lab/e4.html` (`src/e4.css`, `src/e4.js`) is E1's layout, her six parts in her colours with glass, plus those two things. The text block (part 5) is absorbed, not dropped: its two lines ("The workshop", Steph and Deja walk you through every step) lead into a pinned "What to expect" section, and its list of what you get became the six steps of A, B and D (Warm up, Foundations and technique, Across the floor progressions, Hands-on feedback, Choreography, Filming).

What A, B and D do on scroll, and where E4 uses it.

| From | What it does | In E4 |
| --- | --- | --- |
| A, B | Title letters rise out of a mask on load, the facts fade up | Hero title and date and hosts |
| B | Reel stays behind, page moves over it | Hero loop moves slower than the page (E1's parallax) |
| D | Hero video grows as it scrolls away | Hero video scales to 1.12 |
| A, B, D | "What to expect" holds the screen, six steps swap, letters rise and leave | Same, on a dark glass plate over the floor loop, with a lilac light that drifts per step and six progress dashes |
| A, B, D | Blocks fade up as they arrive | Cards, band, intro frame, text and contact slide up once |

With reduced motion on, none of it runs: no parallax, no pin, the loops pause, and "What to expect" is a plain list on a glass plate. With JavaScript off the same list shows. `?freeze=0.5` holds the pinned scene at 50%.

### Measured (2026-12-13, `lab/tools/measure/e-check.mjs`, `e4-scene.mjs`, `e-perf.mjs`, `e-strip.mjs`)

- **Buy reachable.** One buy link is fully on screen at every 300 px step on iPhone 17, iPhone SE, iPhone 17 cut to 600 px tall (all WebKit) and Chromium at 1440. No sideways scroll on any of the four.
- **Faces.** The hero is E1's, so the same share of the face band is under the title: 57% on iPhone 17, 56% on SE, 61% at 600 px, 28% at 1440.
- **What to expect.** At fixed progress, each of the six steps shows one step, inside the plate, on all four profiles. Text contrast on the worst of 24 frames of the playing loop: lowest 4.06 (large text needs 3), on iPhone 17 at 600 px tall. With JavaScript off and with reduced motion, all six steps are visible on phone and desktop.
- **Frame rate.** Whole page in 9 s, iPhone 17 profile on WebKit, three runs per state. Glass as shot 60, 60, 60 fps (p95 19 ms, 0 frames over 20 ms). Glass with the lilac tint 60, 60, 59.6. Glass off 59.8, 59.2, 59.2. This is a Mac's WebKit, not an iPhone GPU. The first build ran 54 fps with 31 slow frames in every run. Switching one layer off at a time found the cause: a 70 px blur on a large lilac light behind the plate, recoloured on every step. The light is now a plain radial gradient that moves and scales, and the page runs at E1's rate.
- **Filmstrips.** `filmstrip-e4-390.jpg`, `filmstrip-e4-1440.jpg`. The What to expect frame shows step 1.

### Index wording

The lab index no longer carries the task line. Titles and descriptions say what each mock-up is, and the "Lab note" under E1 to E3 reads "About this page". The `?freeze` note lives in this file only.

Open. The step text is solid white. A chrome gradient on it vanished in WebKit once the split letters were transformed, so E4 leaves chrome to E3.

## E1 and E4, the cards over the video (task 3.1f)

The owner marked up E1 on his phone: remove the separate panel under the hero and put the three glass cards over the video, in one row under the names. E1 and E4 share `src/e1.css`, so one change covers both.

- **Cards.** The three cards are the last item of the hero's title block, directly under "Steph Smith & Deja Douglas". The dark panel and its two blobs are gone, and the lilac band follows the hero. The title block is padded at the bottom by the height of the fixed buy button plus 18 px, so the cards cannot reach the button on any screen height.
- **Buy button.** On the first screen it sits below the cards with a gap, and it still hides only while the big button is fully on screen.
- **Stamp.** The "Lab / E..." label and the build stamp are gone from E1 to E4, and the stamp is no longer injected into those pages when the lab is built (`vite.config.js`). E2 and E3 changed in that one line only. "23rd Jan" is no longer covered.
- **Small phones.** Under 680 px tall the title drops to 9.5% of the screen height, the gaps tighten and the cards go from 96 to 80 px tall. Title, names, cards and buy button all fit on iPhone SE and at 600 px tall. The cards cover the hosts' hips, and the title still covers their faces, as in E1 before.
- **Card text.** Words no longer hyphenate ("beginners" stays whole).

Measured (2026-12-13, `e-contrast.mjs`, `e-check.mjs`, `e-strip.mjs`, `e-perf.mjs` with `e1,e4`):

- **Contrast on the worst frame.** iPhone 17 profile, 24 screenshots of the playing loop with every glyph hidden. Card text: worst 6.27 (Made for beginners), 6.96, 7.18. Need 4.5. Date 11.89, title 9.49, names 7.81 (E4) and 8.85 (E1), buy button 10.84.
- **Faces.** Share of the face band hidden by the title, names, cards and buy button: 75% on iPhone 17, 75% on SE, 82% at 600 px, 45% at 1440. It was 57, 56, 61 and 28% before the cards moved in. This is the cost of the owner's layout.
- **Buy reachable** at every 300 px step on all four profiles. A first run missed the link once, at 900 px on iPhone 17. A direct check at that position found the small button on screen, and a full rerun had no gaps. I treat the first reading as a timing flake from the page reloading while I edited.
- **No sideways scroll, nothing clipped**, on all four profiles. JavaScript off and reduced motion: every part visible on phone and desktop, parallax stopped.
- **Frame rate.** Same method as before, three runs per state. E1 glass as shot 60, 59, 60 fps. E4 glass as shot 60, 60, 60.
- **Filmstrips.** `filmstrip-e1-390.jpg`, `filmstrip-e1-1440.jpg`, `filmstrip-e4-390.jpg`, `filmstrip-e4-1440.jpg` are redone. The cards frame is gone because the cards are in the hero frame.

## E4 progress rail (task 3.1e)

The six small bars under the text in E4's What to expect card are now a vertical rail on the right edge of the card, centred top to bottom, with the same bars and colours turned on their side. The white bar moves down as the visitor scrolls, from the first step to the sixth. The card has a little more room on its right so no text sits under the rail. With JavaScript off or with reduced motion the section stays the plain list and the rail is not shown. Only `lab/src/e4.css` changed. Screenshots on iPhone 17 at three scroll positions are `e4-rail-before-10.jpg`, `e4-rail-before-60.jpg`, `e4-rail-before-90.jpg`, `e4-rail-after-10.jpg`, `e4-rail-after-60.jpg` and `e4-rail-after-90.jpg`.
