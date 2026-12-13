# Design contract

This file is the contract for colour, type, spacing and motion (AGENTS.md rule 6). Change it first, then the code.

## Temporary: E4 front page

Task 3.1g. Recorded 2026-12-13. The owner picked mock-up E4 as a stand-in front page so a real URL exists. It is not the final design. The final design system replaces this section. Values below come from `lab/src/e.css`, `e1.css`, `e4.css`, `e4.js` and `shared.js` on `task/3.1d-steph-lab` (head b512d4d).

### Colour

| Token | Value | Use |
| --- | --- | --- |
| `--ink` | `#0b0912` | page background, body text on light |
| `--night` | `#16102a` | unused by E4 sections, kept for the glow |
| `--lilac` | `#cdbcf5` | the buy band, small labels |
| `--lilac-deep` | `#8f72dd` | glow behind What to expect |
| `--white` | `#fff` | text on dark |
| `--chrome` | vertical gradient `#fff 0%, #d5d8e3 30%, #7c8091 49%, #f2f4fb 55%, #b3b7c6 78%, #eceef6 100%` | reserved |

Band swashes: `#b79be8`, `#e2d8fa`, `#9b7fe0`. Scrim over the hero video: radial `rgba(8,5,18,.74)` to `.55` at 60% to `0`.

Glass (the card and pill surface): fill `linear-gradient(150deg, rgba(255,255,255,.26), .07 at 46%, .16)` over `rgba(16,11,32,.46)`, `backdrop-filter: blur(20px) saturate(1.5)`, 1px border `rgba(255,255,255,.38)`, inset rim light, drop shadow `0 14px 34px rgba(5,3,14,.35)`. The light variant (big buy button) is `rgba(255,255,255,.82/.5/.7)` over `rgba(205,188,245,.4)` with ink text. The sticky pill is glass over `rgba(12,8,26,.78)`.

### Type

- Display: Anton 400, uppercase, `letter-spacing: .005em`, bundled from `@fontsource/anton` (latin, woff2). Fallback `Impact, 'Arial Narrow', sans-serif`.
- Text: Inter variable 100 to 900, bundled from `@fontsource-variable/inter` (latin, woff2). Fallback `system-ui, sans-serif`.
- Hero title: `min(15.5vw, 12vh)` on phones, `min(9vw, 14vh)` from 900px, line height .95.
- What to expect step titles while pinned: `min(14.5vw, 8svh, 13cqi)` on phones, where `cqi` is the width of the step column, so the longest word ("progressions") always fits beside the dots rail; a word that still cannot fit breaks (`overflow-wrap: anywhere`). From 900px `min(7vw, 11svh)`.
- Section titles: `clamp(34px, 9vw, 48px)` (The workshop), `clamp(30px, 8vw, 42px)` (Contact us), line height .95 to 1.
- Big buy button: Anton 30px, `letter-spacing: .04em`. Sticky pill: Inter 800 15px, `letter-spacing: .08em`, uppercase.
- Body 17px / 1.55. Facts 16px 700. Eyebrow labels 12 to 15px, 700 to 800, uppercase, `letter-spacing: .08em` to `.14em`.

### Spacing and shape

- Page gutter `--pad`: 18px, 48px from 900px.
- Sticky pill height `--pill-h`: 64px plus the bottom safe-area inset. The body and the last section keep that much room at the bottom.
- Radii: pill 999px, big buy 22px, cards 20px, What to expect plate 28px, intro video 26px.
- Hero is one screen (`100svh`, min 520px). The buy band is at least `70svh`. Content column max 960px.
- Breakpoint: 900px. The sticky pill sits bottom centre on phones and top right from 900px.

### Motion

All scroll scenes are scrubbed GSAP timelines on `src/motion/registry.ts`. A scene can be held with `?freeze=<name>:<0..1>`. With `prefers-reduced-motion: reduce` no scene runs, no video plays and no smooth scroll starts.

| Scene | Track | Motion |
| --- | --- | --- |
| `hero-parallax` | hero, top of hero to top of viewport leaving | video `yPercent` 0 to 22 and `scale` 1 to 1.12, ease none |
| `band-parallax` | buy band, enters to leaves | swashes `yPercent` -18 to 18, 22 to -22, -10 to 26, ease none |
| `rise-band`, `rise-intro`, `rise-lead`, `rise-contact` | the section, top at 90% to top at 55% of the viewport | children `y` 46 to 0 and `opacity` 0 to 1, stagger .12 of the scene, ease `power3.out` |
| `expect` | a track of `(steps x 70 + 100)svh`, section pinned for the whole track | six steps, 3 time units apart. Step title letters rise out of a mask (`yPercent` 110 to 0, .6, stagger .02, `power3.out`) and leave (0 to -110, .5, stagger .015, `power3.in`) 2 units after entering. Step number fades in from `x` -16. Glow moves to a new spot per step (1.2). A vertical rail of six dots in the plate's own 40px right gutter (text never enters it) lights the current step. Scrub smoothing .6 s |
| `buy-pill` | the big buy button, fully visible to leaving | sticky pill `autoAlpha` 1 to 0 and back, a jump of 4% of the scene at each end |

Smooth scroll: Lenis, `lerp: .12`, driven by the GSAP ticker, lag smoothing off. Pill fade is `opacity .25s`.

Media: the hero loop plays muted from its poster only when script runs. The What to expect loop loads when it nears the viewport. The intro video is `preload="none"` with a poster, native controls and a glass play button. With script and motion allowed it autoplays muted and loops while in view, and a visible "Sound on" / "Sound off" button switches its soundtrack. The intro is the only clip with an audio track; the hero and floor loops are silent and have no sound control.

### Without script or with reduced motion

Every section is plain content. What to expect is an ordered list of the six steps on a glass plate. The rail, the pin and the glow exist only while a scene runs.
