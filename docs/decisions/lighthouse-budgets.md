# Lighthouse budgets

Gate: `npm run lighthouse` (`lighthouserc.json`). It builds the site, serves it with `astro preview`, runs Lighthouse five times on a phone profile (the Lighthouse default: mobile emulation, simulated slow 4G, 4x CPU slowdown) and fails when the **median of the five** is over a budget. Task 7.3 tightens these.

## Budgets

Rule: `ceil(measured p95 x 1.5)`, rounded up to a round unit. Where the page measures 0, the budget is an absolute floor, because 1.5 x 0 is 0 and a budget of 0 would fail on any change at all.

| Metric                  | Measured p95 (30 runs) | Budget  | Headroom | Chance a clean PR fails |
| ----------------------- | ---------------------- | ------- | -------- | ----------------------- |
| Largest paint           | 621.7 ms               | 1000 ms | x1.61    | 0.00%                   |
| Layout shift            | 0                      | 0.05    | floor    | 0.00%                   |
| Total blocking time     | 0 ms                   | 100 ms  | floor    | 0.00%                   |
| Script bytes (resource) | 0                      | 51200 B | floor    | 0.00%                   |

Floors: layout shift 0.05 is half of Lighthouse's "good" limit (0.1); blocking time 100 ms is half of its "good" limit (200 ms); script 50 KiB is a first allowance for the motion code, which the page does not ship yet.

Raw numbers: min / median / p95 / max over 30 runs. Largest paint 604.5 / 609.6 / 621.7 / 623.0 ms. Layout shift, blocking time and script bytes were 0 / 0 / 0 / 0 in every run.

## Method

- 30 separate Lighthouse runs of the built placeholder page, one `lhci collect` each, from `node scripts/lighthouse-variance.mjs` (raw per-run values in `evidence/lighthouse/runs.json`, which is not committed).
- Statistic gated on: the median of 5 runs per metric (`aggregationMethod: median`).
- Chance of a chance failure: 10000 bootstrap resamples. Each draws 5 of the 30 measured runs with replacement, takes the median, and counts how often it is over the budget. Rerun with `node scripts/lighthouse-variance.mjs --from evidence/lighthouse/runs.json`.

## What bounds the variance

Measured, not assumed. The 30 runs were taken on a laptop with a load average of 41 to 48 (other agents were building and testing at the same time), and largest paint still moved only 18.5 ms (3%) between the fastest and slowest run. Layout shift, blocking time and script bytes did not move at all.

Two things explain it:

- Lighthouse's default simulated throttling does not slow the browser down. It loads the page once at full speed and computes the phone-on-slow-4G numbers from a model of that load, so most of the machine's noise is removed. The only input that varies is the timing of a localhost load.
- The page ships no JavaScript and no images, so there is no script to block the main thread, nothing to shift, and nothing for the paint to wait on. Zero stays zero.

So today the gate fails by chance almost never: 0 of 10000 resamples went over any budget. That will not stay true. Once the page carries video, fonts, GSAP and Lenis, blocking time and largest paint will have real spread. Task 7.3 must rerun `lighthouse-variance.mjs` on the real page and set the budgets again from that measurement.
