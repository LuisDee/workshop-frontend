# Phone testing

Task 2.6c. Recorded 2026-12-12. Each fact is marked "read" when the source text was read at the source, and "summary" when it came through a page summarizer or a search snippet. Re-read a "summary" fact before you rely on it.

## Why

On 2026-12-12 the hero lab showed the dancers' faces behind the title on a real iPhone. The lab scripts had typed `390x844` into desktop Chromium. That is the whole screen of an iPhone 13. A phone browser leaves less, because Safari keeps its address bar and tab bar on screen. Playwright's device list already carries the page area a phone browser leaves, for example `devices['iPhone 15']` at 393x659 on WebKit (read, Playwright 1.66.0).

## The matrix

The table is `scripts/phones.mjs`. `playwright.config.ts` builds one project per row, and the lint rule points to the same table.

| Project | Device key | Page area | What it adds |
|---|---|---|---|
| `phone-iphone-17e` | `iPhone 17e` | 390x651 | The shortest current iPhone page. A hero that fits here fits every taller iPhone. It is also 390 wide, the width of the iPhone 13 and 14 in use. |
| `phone-iphone-17` | `iPhone 17` | 402x681 | The standard iPhone. Same viewport as the 16 Pro and 17 Pro. |
| `phone-iphone-17-pro-max` | `iPhone 17 Pro Max` | 440x763 | The widest and tallest page. It catches layouts that stretch or leave a gap. |
| `phone-galaxy-s24` | `Galaxy S24` | 360x780 | Chromium on Android. It is the narrowest page in the matrix, and the only one that does not run WebKit. |

Each iPhone also has a `-in-app` project, tagged `@in-app`. It is the same device with a page area `IN_APP_HEIGHT_CUT` shorter.

### Why these phones

- The four iPhone 17 models took 80% of United States iPhone sales in the December 2025 quarter. Source: CIRP, 2026-01-28 (summary of the headline, the post is paywalled).
- For calendar Q1 2026, a PhoneArena article that cites CIRP gives iPhone 17 at 23%, 17 Pro at 24%, 17 Pro Max at 26% and 17e at 4% (summary of a search snippet, the page returned HTTP 403). The 17e is the smallest row and has the lowest share. It stays because it is the shortest page, and a failure there is the one that hides content.
- Samsung is the largest Android brand in the United States, at 24% in Q1 2026 (Omdia, Android Authority, 2026-05-27, read). No source ranks United States Android models. Playwright has no key for the Galaxy S26 or A07, so `Galaxy S24` is the closest Samsung key. This choice is a judgment, not a measured share.
- Not found: a 2026 per-model United States share that was read in full. The matrix follows the sales data above and should be re-checked when Apple ships a new size.

## The Instagram case

Instagram opens links in an in-app browser. Meta publishes no figure for the page area it leaves on iOS.

The one measurement found is the table on andy.isd-group.com, version dated 2026-04-14, which lists `window.innerHeight` per app on an iPhone 15 Pro (summary, the page was read through a summarizer, iOS 17, not iOS 26):

| Browser | Height |
|---|---|
| Safari, bars collapsed | 695 |
| Instagram | 658 |
| Facebook | 673 |
| Threads | 627 |
| Reddit | 608 |

Instagram at 658 is within 1 px of Playwright's `iPhone 15` height of 659. So the plain device projects already model Instagram on that table. The `-in-app` projects are not an Instagram measurement. They are a deliberately cautious case, and `IN_APP_HEIGHT_CUT` is 32 because Threads, another Meta app, leaves 32 px less than the Playwright height (659 minus 627). The number is a proxy from one third-party table. It has no safe-area figure and no iOS 26 measurement.

## What the checks do

- A lint rule fails on a literal phone-sized viewport in `tests/`, `scripts/`, `lab/` and `playwright.config.ts`. A phone size is an object with a width from 280 to 500 and a height from 500 to 1000, or a `--window-size=390,844` argument. Take sizes from `devices[...]` or from `scripts/phones.mjs`. The desktop size 1440x900 is not matched.
- `npm run check:checks` seeds four typed phone sizes, one each in `tests/e2e`, `scripts`, `lab/src` and a new project in `playwright.config.ts`, and requires lint to fail on each.
- The lint rule reads literal numbers only. It does not follow a size held in a variable, such as `const width = 390`. A reviewer catches that form.
- `toBeFullyVisible` in `tests/e2e/fixtures.ts` passes when the element is entirely inside the page area and `document.elementFromPoint` at nine points (the corners, the edge midpoints and the centre) finds the element, a child or a parent. It fails with the name of the covering element. `tests/e2e/visible-at-load.spec.ts` applies it to the title and the buy link on every project.
- `npm run check:checks` also seeds a fixed bar over the link and requires `test:e2e` to fail. Run by hand, the seeded bar failed the 16 title and buy link tests, which is both on each of the 8 projects.
- `tests/unit/phone-matrix.test.ts` loads `playwright.config.ts` and requires the e2e projects to be exactly the eight pinned names. `check:checks` removes `iPhone 17e` from `scripts/phones.mjs` and requires that test to fail.
- `tests/e2e/engine.spec.ts` reads `navigator.vendor` from the running page in every project: Apple for the iPhones, Google for Galaxy and `offline-desktop`. It does not use the user agent, because the device descriptor sets the iPhone user agent even when the project runs Chromium. `check:checks` switches the iPhone projects to Chromium and requires the `phone-iphone-17` run to fail.
- Sideways overflow: with `isMobile`, Chromium grows the layout viewport to fit wide content, so `window.innerWidth` becomes the content width (measured 632 on `phone-galaxy-s24` with a 600 px title, against 360 configured) and `toBeFullyVisible` passes. WebKit keeps the viewport, so it failed on the iPhones. `visible-at-load` now compares `scrollWidth` and the right edge of the title and the buy link with the width the project configures, in every engine. `check:checks` applies the rule `@media (max-width: 500px) { main > h1 { min-width: 600px } }` and requires the `phone-galaxy-s24` run to fail.
- The brief asked for no 600 px tall case and no `iPhone SE (3rd gen)`, so neither is in the matrix.
- The page has no real buy link yet. The placeholder link points to an in-page anchor. The task that adds the Stripe Payment Link replaces it.

## Time

Measured on the author's laptop, 2026-12-12, and each run includes `npm run build` and the preview start:

| Run | Wall time |
|---|---|
| One phone project, `phone-iphone-17e` | 9.7 s |
| `npm run check:checks`, with the four phone faults added (each e2e fault builds and runs a project) | 406 s inside `npm run verify`, which took 8 min 21 s in all |
| `npm run test:e2e`, every project, 145 tests | 36 s (an earlier run on the same laptop took 68 s) |

Measured in CI, the `test` gate, which includes `npm ci`, the browser install and the unit tests: 2 min 21 s on `main` before this change and 3 min 44 s on the pull request. The matrix adds about 83 s.

Every project runs on every pull request. The gate stays under the 10 minute limit in `.github/workflows/ci.yml`. There is no nightly tier yet. Move the iPhone 17 Pro Max and the `-in-app` projects to a scheduled workflow when `npm run test:e2e` passes 5 minutes in CI. The `@in-app` tag lets a workflow select them with `--grep @in-app`. Before a release, run the whole matrix once and do the real-device checks in the table below.

## What this does not cover

| Layer | Covers | Does not cover |
|---|---|---|
| This matrix, WebKit on a desktop | Page area, layout, hit testing and WebKit rendering at real phone sizes | Mobile Safari. It has a different engine build, a collapsing address bar, safe areas, rubber-band scrolling and real touch. |
| iOS Simulator | Mobile Safari itself, with its real bars | Needs full Xcode, which this project does not install (question Q31). Not done. |
| A real-device cloud | Playwright on real iPhones, for example BrowserStack | Not signed up. This is the next layer after the Simulator. |
| By hand on a real phone | The Instagram in-app browser, with screenshots | Not automatable. Task 7.1 owns it. |

A pass in this matrix means the page fits the Playwright page area. It does not mean the page works in Mobile Safari or in Instagram.
