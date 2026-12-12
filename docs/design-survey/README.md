# Design survey

Task 1.4. Eight references, each opened in Chrome for Testing 131 at 390x844 (mobile emulation) and 1440x900 on 2026-12-12. Screenshots are in `shots/`, named `<site>-<width>-top.jpg` (first paint after about 3 seconds, cookie banner dismissed) and `<site>-<width>-scene.jpg` (after scrolling by mouse wheel to the depth named in each section).

All eight loaded. The Codrops article and demo returned a Cloudflare challenge to headless Chrome with its default user agent, and loaded with a desktop Chrome user agent.

How the numbers were taken. Type share is computed `font-size` divided by viewport width, read with `getComputedStyle` on the largest text node in view. Leading is `line-height` divided by `font-size`. Tracking is `letter-spacing` in em. Where a site draws its headline in an image, SVG or canvas, the section says so and gives the width of that element instead. Library names come from `window` globals and script file names. "Transformed elements" counts elements with a non-identity computed `transform`. Word counts in the sections are read from the screenshots, because split-letter markup inflates a DOM count.

The owner has chosen heels. Fit lines judge heels only.

## champions4good.club

- Take. Hero is five words in a stepped stack, Druk Condensed. Largest word is 316.8px, 22.0% of width at 1440, leading 0.51. At 390 it is 72px, 18.5%, leading 0.60.
- Take. One idea per screen. "FINALLY / NO BORING NETWORKING" is four words and the letters go from grey to black as you scroll. "SONDERN" comes with one 14-word line.
- Take. Each chapter is one flat field: plum, then white, then teal. One word in the headline is italic (GAME), which is the only accent.
- Motion. Webflow interactions plus Lenis, no GSAP. 17 SVG Lottie shapes, a black ball and a cut-out figure move with scroll. 485 transformed elements at 1440.
- Call to action. A pill button "Kennenlern-Call buchen" sits in the fixed header at 1440. At 390 the header shows "Menu" only, so no action is in reach on the first screen.
- Reject. The page is 19,734px tall at 1440, 21.9 screens. A workshop page needs fewer than ten.
- Reject. The call to action disappears on phones.
- Heels fit. High. Scene shot at scrollY 2040 (1440) and 1920 (390).

## matvoyce.tv

- Take. Two words fill the screen. MAT sits top left, VOYCE bottom right, a tilted video card between them. 412.5px is 28.6% of width at 1440, 156px is 40.0% at 390. Leading 0.70, tracking -0.02em, slanted uppercase F37 Judge.
- Take. Each work clip is one full-bleed tilted card per screen with no caption. The page is 7,245px at 1440 and 3,998px at 390.
- Take. Hero has two words and three small labels. Everything else waits for the scroll.
- Motion. Per-letter transforms (a letter translated 132px at 1440, 49px at 390), 182 transformed elements, one full-viewport canvas at 1440, Lenis at 1440 only.
- Call to action. None. The only controls are "MENU +" and four social links, all fixed.
- Reject. A preloader with a percent counter. It still read 61% at 4.5 seconds in one run. Content must show without waiting.
- Reject. No readable offer. The page sells a name, not an event.
- Heels fit. High for the slanted, loud type. Scene shot at scrollY 2040 (1440) and 1680 (390).

## podium.global

- Take. White first screen. A blob mask plays footage, with one 11-word line bottom left at 24px (1.7% of width, leading 0.9) and a "SCROLL DOWN" cue. The page then flips to black and media tiles drift at different depths.
- Take. The white to black flip marks the move from claim to work.
- Type is small. Largest live text on the page is 67.5px, 4.7% of width at 1440. At 390 the section label "work" is 63.3px, 16.2%, Futura bold uppercase, leading 0.9, tracking -0.01em. The image does the shouting.
- Motion. One full-viewport canvas (WebGL), Lenis, 30 video elements. 603 transformed elements at 390, 47 at 1440.
- Call to action. Fixed header with WORK, ABOUT, CONTACT at about 12px, plus a "List view" toggle at the bottom.
- Reject. The canvas mask. The plan drops WebGL distortion as too costly on phones.
- Reject. Load time. The `load` event did not fire within 45 seconds in two headless runs at 1440.
- Heels fit. Medium. Sleek, but the type is too quiet for a sale page. Scene shot at scrollY 2040 (1440) and 1920 (390).

## solk.com

- Take. Restraint. A full-bleed photo with one centred six-word line, then image pairs, then a centred 65-word paragraph in white space. Hero line is 20px, 1.4% of width at 1440, and 14px, 3.6% at 390.
- Take. Fixed header with menu, Women, Men, account and bag. The shopping path is one tap away on every screen at both widths.
- Take. Pages are short. 3,936px at 1440, 4.4 screens.
- Motion. GSAP with plugins and Lenis are loaded. Little moves. 18 transformed elements at 1440, 20 at 390.
- Reject. Two overlays on the first view, a cookie banner and then a "Hello from Switzerland" country modal. The modal is in the scene shots. We need neither.
- Reject. No display type. The largest text on the page is 26px, 1.8% of width.
- Heels fit. Low for the hero, useful for quiet detail scenes such as venue and what to wear.
- Scene shots at scrollY 1560 (both widths).

## kingoholi.com

- Take. The closest match to the subject, a choreographer's own site. Hero is full-bleed performance video with a smaller video card centred, labelled "01 05 Chase & Status - Baddadan". No live headline at load. The largest text is the 16px logo.
- Take. On scroll the video blurs and dims, and four phrases cross in at the screen corners, two or three words each: "King O'Holi", "Performance Director", "Choreographer", "Founder of Space To Create". 96px, 6.7% of width at 1440. 52px, 13.3% at 390. Inter regular, leading 1.2, tracking -0.05em.
- Take. The phrases are followed by a portrait and one paragraph of about 90 words at 18px.
- Motion. Looks Framer-built (font names carry "Placeholder"), Lenis loaded, 11 video elements, about 180 transformed elements.
- Call to action. Fixed header: About, Services, Work, Contact at 16px, and a menu icon. No buy control.
- Reject. Light grey type on a blurred frame has weak contrast. Justified body text at 390 opens wide gaps.
- Reject. 11 videos on one page.
- Heels fit. High, if the footage is strong. Scene shot at scrollY 2040 (1440) and 1920 (390).

## klim.co.nz

- Take. One object and one idea per screen, on native scroll. No Lenis or GSAP detected. Hero is a WebGL canvas with a 3D chair and a slider labelled "Die Grotesk". Two or three words are on screen.
- Take. Each next screen is a full-bleed block: orange, yellow with a topographic pattern, then photographs. The specimen name sits in a small chip bottom left.
- Take. Chips (a label on a solid colour) stay legible over any photo, in both the header and the caption.
- Type. Largest live text on the page is 36px, 2.5% of width at 1440, and 21px, 5.4% at 390, leading 0.98. The giant "GEO GRAPH" words are not live text. They are drawn in the canvas or video.
- Call to action. Fixed header with "Klim Type Foundry" and "Fonts" chips, and a menu icon at 390.
- Reject. The WebGL hero and the slider. The hero has no words and no offer.
- Reject. Giant words that are pixels. Rule 7 needs the content visible without JavaScript.
- Heels fit. Medium. Borrow the colour-block rhythm and the chips. Scene shot at scrollY 2040 (1440) and 1920 (390).

## yes-dancebiennale.dk

- Take. The dates are the display type. "26.08-28.09" is Albert Sans weight 200, leading 1.0, at the bottom right of full-bleed performance video. 64px, 4.4% of width at 1440. 40px, 10.3% at 390. Title, date and place as the hero is the pattern a workshop page needs.
- Take. The wordmark is an image. 472px, 33% of width in the header at 1440, 95px, 24% at 390. A second wordmark about 95% wide closes the page (read from the screenshot).
- Take. A four-line menu list steps to the right one indent per line. About 12 live words on the first screen.
- Take. Portraits slide up to a pink block with two dark pill buttons, "Program" and "Om biennalen", at about 16px. The call to action is mid page, not in the hero.
- Motion. GSAP and ScrollTrigger are loaded on a Webflow page. Little moves. 14 to 18 transformed elements. The page is 2,764px at 1440, 3.1 screens.
- Reject. Weight 200 over video loses contrast at 390. The action is below the hero. The Danish and English toggle does not apply.
- Heels fit. High for date-as-type and the strip of dancers. Scene shot at scrollY 960 (1440) and 1680 (390).

## codrops.com, "DO NOT SCROLL" demo and article

- Take. One word per scroll step. DO, then NOT, each centred, scaled up, trailing a ramp of colour copies from yellow to magenta to purple, then gone.
- Type. 230.4px, 16.0% of width at 1440. 85.8px, 22.0% at 390, before the zoom tween. Frama uppercase, leading 0.78, tracking -0.04em.
- Numbers from the article (Antoine Wodniack, 2026-11-10). Each step is 200lvh of scroll. A first tween uses `power3` and then the SlowMo ease so the word holds still in the middle. A second tween zooms. Lenis smooths the scroll. The author says to animate a few words at a time, at the pace you would read them aloud.
- Words per screen. One.
- Call to action. None.
- Reject. 200lvh per word. Four facts cost 800lvh, so spend it on one scene only.
- Reject. The article does not mention reduced motion. Our rule 8 needs a still version of each step.
- Heels fit. High as one teaser scene with a fact per step. Scene shot at scrollY 2040 (1440) and 1920 (390).

## Five moves that recur, and which direction wins

1. One idea per screen. The display line holds one to five words (codrops demo 1, matvoyce 2, kingoholi 2 to 3, champions4good 5). Sentences come after, in small type.
2. Display type takes 16% to 40% of the width, with leading 0.5 to 0.8 and tracking -0.02em to -0.05em (champions4good 22.0% at 0.51, matvoyce 28.6% at 0.70, codrops 16.0% at 0.78). On a phone the share rises for matvoyce (28.6% to 40.0%) and codrops (16.0% to 22.0%). Do not shrink it for 390.
3. Each chapter is one flat colour field and the field changes at the chapter cut. champions4good goes plum, white, teal. klim goes orange, yellow, photo. podium goes white, black.
4. Footage or a cut-out figure sits behind or beside the type (kingoholi, yes-dancebiennale, matvoyce cards, champions4good figures). The type stays flat and live.
5. A fixed header with three to five links appears on 7 of 8 sites, and Lenis is detected on 5 of 8 (champions4good, kingoholi, matvoyce at 1440, podium, solk). Only champions4good puts a button in the header, and only at 1440. Nobody keeps an action in reach on a phone. Ours should.

Direction for heels. **Stacked Poster** is favoured. champions4good and matvoyce run two to five words at 22% to 40% of the width, on flat colour, and stay loud with little imagery. That matches the plan's stand-in footage. Use one slanted or italic word as the accent, as champions4good does with GAME.

Field Film is second. kingoholi shows a choreographer's page can be footage-first, but it needs strong clips, and the plan has stock clips only (Q5). Use footage in one scene, not the hero.

Specimen Flood has no support. None of the eight scrubs a variable font axis on scroll. klim and yes-dancebiennale support the flat colour change per chapter, which Stacked Poster can take without the weight animation.

Reject across the set: preloaders (matvoyce), stacked overlays (solk), WebGL heroes (podium, klim), 200lvh steps for more than one scene (codrops), and a header with no action on phones (champions4good).
