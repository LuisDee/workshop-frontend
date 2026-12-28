# Design contract

This file is the contract for colour, type, spacing and motion (AGENTS.md rule 6). Change it first, then the code.

## Film in indigo

Task 3.5. Recorded 2026-12-20. The owner and Steph chose the comp "Film in indigo" and asked for it on the real stack. It replaces the E4 front page. The comp is the reference; every value below is read from it. One stylesheet, `src/styles/film.css`, holds all of it, and `Layout.astro` loads it, so the front page, `/thanks`, `/cancelled`, the 404 page and the four policy pages wear the same type and colour.

The page is footage edge to edge with the title set on it like a title card. Indigo light sits behind type and glass only. No colour is ever laid over footage: only the neutral dark fades below, for legibility.

### Colour

| Token | Value | Use |
| --- | --- | --- |
| `--ink` | `#0A0910` | page background, text on a lilac key |
| `--text` | `#F5F0EA` | body text, warm off-white |
| `--soft` | `#C4BAD9` | secondary text on the page (the comp's second `--soft` wins) |
| `--lilac` | `#D9C4F2` | the word "Workshop" in the title, the pressed Buy key |
| `--line` | `rgba(217,196,242,.2)` | hairline rules on the page (the comp's second `--line` wins) |

Text colours over footage and glass: `#E2DBE8` (facts, early-bird line, fine print), `#D3CBDC` (hero note), `#EDE7F2` (step descriptions). The pressed Buy key: gradient `#BDA0EA`, `#D9C4F2` at 48%, `#EADDFB`, text `#1B1230`.

Indigo glow, behind type and glass only, never over footage: `rgba(75,76,207,.86)`, `rgba(75,76,207,.34)`, `rgba(75,76,207,.5)`, `rgba(75,76,207,.46)`, `rgba(110,104,224,.5)`, `rgba(110,104,224,.4)`, `rgba(200,180,255,.5)`, `rgba(200,180,255,.46)`, `rgba(200,180,255,.34)`, `rgba(200,180,255,.3)`, `rgba(200,180,255,.26)`. The placement of each glow is in `film.css` (`.statement::before`, `.expect::before`, `.tickets::before`, `.contact::before`).

Neutral dark fades on footage, the only layer over a video: hero `rgba(10,9,16,.18)` to `0` at 14%, `0` to 20% on phones (46% from 1024px), `.52` at 34% and `.78` at 50% on phones (`.7` at 76%; the phone stops moved up from 40% and 68% on 2026-12-20 because the title sat on bright footage at 1.3:1; the `.52` stop was added with the terms line under the hero button, which lifts the title into lighter footage and took it to 2.7:1), `.96` at 92% (`.97` at 96%), `--ink` at 100%. Tickets footage: `--ink` to `0` at 14%, `.2` at 60%, `--ink` at 100%; from 1024px a side fade `0` at 62%, `.86` at 90%, `--ink` at 100%.

Film grain: a fixed, pointer-transparent noise layer at `opacity .42`, `mix-blend-mode: overlay`, z-index 40, on every page.

### Type

- Display: Instrument Serif 400, normal and italic, self-hosted from `public/fonts/` (latin subset). Fallback `"Times New Roman", serif`. Headings, the price, the step titles, the contact names, the dialog heading. SIL Open Font Licence 1.1, text in `public/fonts/OFL-instrument-serif.txt`.
- Text: Inter Tight, variable weight 400 to 600, self-hosted from `public/fonts/` (latin subset). Fallback `system-ui, sans-serif`. SIL Open Font Licence 1.1, text in `public/fonts/OFL-inter-tight.txt`.
- The first screen uses all three files, so all three are preloaded. Nothing else is.
- Body `1.0625rem / 1.55`, weight 400, `-webkit-font-smoothing: antialiased`.
- Hero title `clamp(3.25rem, 14.6vw, 4.25rem)`, line height .92, `letter-spacing -.02em`; from 1024px `7rem`, line height .88. "Heels" is italic, the last word is `--lilac`.
- Section titles `clamp(2.75rem, 11vw, 3.5rem)`, line height .98, `letter-spacing -.015em`; from 1024px `4.5rem`.
- Statement `clamp(2.5rem, 11vw, 3.625rem)`, line height 1.02; from 1024px `5.25rem`, line height .96.
- Intro, the `#workshop` section (`.statement`, `workshop.intro` in the content file): the heading is set at the statement size and the visible `h2`. Below it, `28px` down and at most `32rem` wide: a lead line `1.1875rem / 1.45` in `--text`; then, `36px` down, the highlights, a list where each row has a `1px` top rule `rgba(255,255,255,.14)`, `16px` padding above and below, an `h3` title in Inter Tight 500 `1.0625rem` in `--text` and one line `1rem / 1.5` at `rgba(245,240,234,.72)`; then, `22px` down, a closing line in Instrument Serif `1.5rem / 1.25` in `--text`. No pills, icons or numbers. On phones the panel is `18px` from each screen edge (more where a safe-area inset is larger), padded `34px 26px 30px`, at most `35rem` wide and centered from `37.25em`. From 1024px the heading and the body sit in two equal columns, tops aligned, `72px` apart, at the content width. Steph's redesign, 2026-12-21.
- Price `5rem / 1`. Step titles `1.625rem`; from 1024px `2.25rem`. Contact names `2rem`; from 1024px `2.5rem`.
- Buy button: Inter Tight 600, `1.0625rem`, `min-height 56px`, padding `0 34px`.

### Spacing and shape

- Gutter `--gutter`: 24px, 48px from 1024px. Content width `min(100% - 2 * gutter, 76rem)`.
- Breakpoint: 1024px. Below it the hero shows one video and the layout is one column. From it the hero shows three videos side by side, the steps are three across, tickets put footage left and the ticket right, contact is two columns.
- Hero is `100svh`, at least `40rem`. Section spacing: statement `112px` above (`176px` from 1024px), expect `120px` (`200px`), tickets `120px` (`160px`), contact `120px` above and `112px` below.
- Radii: Buy pill 999px, ticket card 28px, dialog 28px, dialog close 999px.
- Focus: `2px solid --text`, offset 4px, on `:focus-visible`.

### Glass

Buy button (`.btn`): clear glass over footage. A neutral dark base layer `rgba(10,9,16,.3)` sits under a white sheen (`radial-gradient` top light, then a vertical `.14 / .03 / .13`), `backdrop-filter: blur(12px) saturate(190%) brightness(1.05)`, a lit rim (`::before`, a 1px mask ring from `.95` to `.08` to `.75`), a specular sweep (`::after`, `blur(4px)`, top half), inset highlights and a deep drop shadow. Hover brightens the sheen. Pressed (`:active` only, never a script) is a solid lilac key with ink text, moved down 2px, the sweep gone. The exact rules are in `film.css` under `.btn`, copied from the comp.

Ticket card: `rgba(14,11,22,.5)`, 1px border `rgba(245,240,234,.26)`, `backdrop-filter: blur(26px) saturate(125%)`.

Intro panel (`.statement__panel`): the heading, lead, highlights and closing line of the intro sit on the ticket card's material, one rule in `film.css` shared with `.ticket` (fill, top highlight, 28px radius, never a pill). Steph's spec changes three things on the intro card only: the border is `rgba(255,255,255,.14)`, the blur is `blur(18px) saturate(125%)`, and a soft lilac glow `0 0 80px -20px #6f63c9` sits under the drop shadow. Where `backdrop-filter` is missing, or with `prefers-reduced-transparency`, both use a solid fill `rgba(14,11,22,.9)` and no blur.

Dialog sheet and its close button (`.sheet`, `.sheet__x`): a white sheen over `rgba(28,22,56,.46)`, border `rgba(245,240,234,.28)`, `backdrop-filter: blur(30px) saturate(140%)`; backdrop `rgba(10,9,16,.5)` with `blur(3px)`. Rules copied from the comp. Port fix: on phones the sheet fill is `rgba(28,22,56,.62)` instead of `.46`, so the page behind never competes with the sheet text when a browser does not draw the blur. The comp's looker saw the page nearly sharp behind the sheet on a phone. The cause is the screenshot tool, not the markup: Playwright's headless WebKit draws no `backdrop-filter` at all, even on a plain fixed `div` (checked 2026-12-20). The blur is in the CSS (`-webkit-backdrop-filter` too) and is unchanged; only the fill moved, and only below 1024px.

### Sale states

The page content for each state is one table in `src/lib/sale-view.ts`, `Record<SaleState, ...>`. A missing state fails to compile. `isSelling` and the link come from `sale-state.ts` and the payment port, unchanged.

| State | Hero control | Hero note | Ticket card |
| --- | --- | --- | --- |
| `early` | Buy now, the checkout link | `$50 early bird, until 31 December EST`, from the file | Pay today, `$50 USD`, the early-bird sentence, rows, Buy now, "The checkout shows the final price." |
| `on-sale` | Buy now, the checkout link | `$65 a ticket` | Pay today, `$65 USD`, rows, Buy now, fine print |
| `draft` | as `early` or `on-sale`, whichever price is open | as that state | as that state. `isSelling('draft')` is true, so a draft workshop shows a live Buy |
| `sold-out` | "Sold out", a flat status pill, no link | "Follow Steph and Deja on Instagram for the next workshop." | the figure reads "Sold out", no Buy, no early line |
| `cancelled` | "Cancelled", flat pill | "This workshop is cancelled" | the figure reads "Cancelled", no Buy |
| `over` | "Sales closed", flat pill | "Ticket sales have closed" | the figure reads "Sales closed", no Buy |

The comp also draws "On sale soon" (`[data-sale=soon]`: a transparent pill with a hairline border and no press). No `SaleState` produces it. The CSS is carried and unused. Whether `draft` should mean "on sale soon" is the owner's decision.

No state prints a count of places left.

### Dialogs

Refund policy, Privacy policy, Terms and FAQ open as frosted glass over the page, on a native `<dialog>` and `showModal()`. They close on the close button, on Escape and on a press on the dim backdrop. Focus returns to the link that opened them. The footer links are plain `<a href>` to `/refund/`, `/privacy/`, `/terms/`, `/faq/`; script only intercepts them to open the dialog. The text of the dialogs and of those pages is one file, `src/content/policies.json`. Phones: a bottom sheet (`inset: auto 12px 12px`, at most `min(84svh, 44rem)`). From 1024px: centred, `38rem` wide.

### Motion

All scroll scenes are timelines on `src/motion/registry.ts`, scrubbed by ScrollTrigger, with Lenis smooth scroll (`lerp .12`) on the GSAP ticker. A scene can be held with `?freeze=<name>:<0..1>`. A held page shows the posters, pauses every clip and drops `backdrop-filter`, because Chromium rasters the glass differently from one run to the next and the filmstrip must be byte-identical. With `prefers-reduced-motion: reduce` no scene runs, no video plays, no smooth scroll starts, and the hero entrance does not animate.

| Scene | Track | Motion |
| --- | --- | --- |
| `hero-parallax` | hero, top to bottom leaving the top | the footage frame moves down by up to 22% of its height; the title card moves up by `110px * (1 - e^(-.1 * scrolled / 110))` |
| `expect-drift` | the "What to expect" heading, entering to leaving | `y` -16px to 16px |
| `tickets-parallax` | the tickets footage frame, entering to leaving | the video, scaled 1.17, travels `yPercent` -8 to 8 |
| `expect` | the six-step list | One step is lit at a time. Each step has a weight `--w` from 0 to 1. The lit title is the one on a line 40% of the way down the screen. A lit step opens to show its paragraph; the weights add up to 1, so the list keeps one height. Progress 0 puts the first step on the line, 1 puts the last. Steps that share a row (from 1024px) take turns within 3% of the viewport height either side of that row. A step stays fully lit for 1.5% of the viewport height either side of its line. The list carries `data-lit-at`, the line of each step in px from its top, so a test finds the progress of a step |

The hero entrance is CSS only: the footage fades and settles over 1.6s and the title card rises over 1s, under `prefers-reduced-motion: no-preference`.

Media: the hero loop (three clips from 1024px, one below it), the tickets loop and the heels clip are muted H.264, have a poster, and play only when script runs and motion is allowed. Nothing autoplays without script. The tickets loop loads when it nears the viewport. No clip has an audio track.

### Without script or with reduced motion

Every section is plain content. The step list shows all six titles with their paragraphs open. The "Your time" row is hidden. The parallax scenes do not move anything. The footer links reach the plain pages.

## Early-bird tickets (2026-12-27)

While capped early tickets are available, the hero note reads `$50 early bird, until 31 December EST or sold out` with the price and deadline from the workshop file. The ticket sentence says the price holds until the date “or until it sells out” and keeps both prices. Neither says “limited places”: the front page makes no promise about places. With no cap the existing early wording stays. When capped early tickets sell out, both Buy links, the hero note and the ticket figure switch to standard and the ticket says “Early bird has sold out.” After the deadline only standard pricing remains and the ticket still says “Early bird has sold out.” (owner, 2026-12-28). Never print inventory counts.

When early is primary and a verified standard address exists, the ticket fine print reads "If early bird is closed, buy a standard ticket for $65." The link uses the short standard price. Show it without script and on a failed or unknown read while early leads. Hide it on a known answer or when showing standard. A sold-out or closed answer selects standard. After 30 seconds only the "Sold out" line and follow links expire. Reuse the existing typography, links and spacing without animation.
