# Lighthouse budgets

> Numbers come from the hosted CI run of this change (ubuntu-latest, median of 5 gate runs: largest paint 615.5 ms, layout shift 0, blocking time 0, script 139906 B, media 0, image 0) and agree with the local three-run median (610.2 ms, 139646 B). The gate prints these medians in its log on every run. Video-bytes and image-bytes values are floors, because the page on `main` has no video or image.

Gate: `npm run lighthouse` (`lighthouserc.json`). It builds the site, serves it with `astro preview`, runs Lighthouse five times on a phone profile and fails when the **median of the five** is over a budget. It also fails when a built page has a `<video>` with no `poster` attribute, because Lighthouse has no audit for that.

## Phone profile

`settings.formFactor` is pinned to `mobile`, so Lighthouse applies its own built-in phone emulation (Moto G Power class, from `core/config/constants.js` in 13.8.0) with simulated slow 4G and a 4x CPU slowdown. No screen size is typed here. AGENTS.md rule 12 forbids typing a phone size by hand, and the Playwright device list does not feed Lighthouse.

## Budgets

Rule: the median of the runs on `main`, plus about 15 percent, rounded up to a round unit. Where the page measures 0, or has none of the thing, the budget is an absolute floor, because 1.15 x 0 is 0 and a budget of 0 would fail on any change at all.

| Metric                     | Median on CI, main | Budget     | Basis                                |
| -------------------------- | ------------------------ | ---------- | ------------------------------------ |
| Largest paint              | 615.5 ms                 | 700 ms     | x1.14                                |
| Layout shift               | 0                        | 0.05       | floor, half of Lighthouse's "good"   |
| Total blocking time        | 0 ms                     | 100 ms     | floor, half of Lighthouse's "good"   |
| Script bytes (transferred) | 139906                   | 160000 B   | x1.14, rounded up to 10000 B         |
| Video bytes (transferred)  | 0                        | 1000000 B  | floor, see below                     |
| Image bytes (transferred)  | 0                        | 300000 B   | floor, see below                     |

`resource-summary:<type>:size` in Lighthouse CI asserts the transferred size of that resource type, so the media and image budgets measure bytes on the wire.

The main page has no video and no image today, so the media and image budgets are floors, not measurements. They are set above what the E4 front page ships (below) so that branch does not start red on bytes, and below the seeded 400 KB raw image fault, which pushes the image total over 300000 B. When a page with real media lands, rerun `node scripts/lighthouse-variance.mjs --runs 3` and set both from that measurement.

## E4 front page, for information only, not a budget

Branch `task/3.1g-e4-front-page`, three runs with the same profile and the scripts of this branch, on a scratch checkout.

| Metric                  | Min     | Median  | Max     |
| ----------------------- | ------- | ------- | ------- |
| Largest paint (ms)      | 772.1   | 778.8   | 1746.7  |
| Layout shift            | 0.0035  | 0.0035  | 0.0035  |
| Total blocking time (ms) | 7.5    | 13.5    | 53.5    |
| Script bytes            | 150913  | 150913  | 150913  |
| Video bytes             | 561165  | 561165  | 561165  |
| Image bytes             | 152559  | 152559  | 152559  |

Largest paint on E4 is over the 700 ms budget by its median (and one run measured 1747 ms). That branch must either bring largest paint down or move the budget with this document, with a new measurement.

## Method

- Three separate Lighthouse runs of the built page, one `lhci collect` each, from `node scripts/lighthouse-variance.mjs --runs 3` (raw values in `evidence/lighthouse/runs.json`, which is not committed). The script prints min, median, p95 and max for every metric in the gate, and the chance that a median of five exceeds the budget.
- Statistic gated on: the median of five runs per metric (`aggregationMethod: median`). Five runs follow the Lighthouse variability guidance, which recommends five runs and the median. Throttling stays `simulate`, which is what the guidance recommends for a CI runner, because it models the slow phone from one fast load instead of slowing the machine down.
- Everything except largest paint was identical in every run on `main`. Largest paint moved 66 ms across the three runs.
- Gate time on this laptop: see the pull request body. The gate has to stay under five minutes on CI: build, five runs and the poster check.

## Seeded faults

`npm run check:gates` seeds each of these into a copy of the repo and expects the gate to go red, after confirming the clean copy is green:

- a page with a 120 KB blocking script (largest paint and blocking time),
- a page with an unoptimised 400 KB image (image bytes),
- a page with a video that has no poster (the poster check).

A fourth fault, a 1.2 MB video with a poster, stayed green: Lighthouse does not count the bytes of a file the browser cannot play, and a real encoded video of that size is not worth committing for a fixture. The video byte budget is therefore asserted but not seeded; the first page with a real video should add that fault with a small real mp4.

The gate takes about 1.5 minutes on CI (job 1m32s: install, build, five runs, poster check).
