# Lighthouse budgets

Gate: `npm run lighthouse` (`lighthouserc.json`). It builds the site, serves it with `astro preview`, runs Lighthouse five times on a phone profile (the Lighthouse default: mobile emulation, simulated slow 4G, 4x CPU slowdown) and fails when the **median of the five** is over a budget. Task 7.3 tightens these.

## Budgets

Rule: `ceil(measured p95 x 1.5)`, rounded up to a round unit. Where the page measures 0, the budget is an absolute floor, because 1.5 x 0 is 0 and a budget of 0 would fail on any change at all.

| Metric                  | Measured p95 (30 runs) | Budget  | Headroom | Chance a clean PR fails |
| ----------------------- | ---------------------- | ------- | -------- | ----------------------- |
| Largest paint           | 636.9 ms               | 1000 ms | x1.57    | 0.00%                   |
| Layout shift            | 0                      | 0.05    | floor    | 0.00%                   |
| Total blocking time     | 0 ms                   | 100 ms  | floor    | 0.00%                   |
| Script bytes (resource) | 137813                 | 210000 B | x1.52   | 0.00%                   |

Floors: layout shift 0.05 is half of Lighthouse's "good" limit (0.1); blocking time 100 ms is half of its "good" limit (200 ms). Script bytes are not a floor: the page already ships the motion code, 137813 B in every run, and the budget is that times 1.5 rounded up to 10000 B.

Raw numbers: min / median / p95 / max over 30 runs. Largest paint 604.4 / 608.3 / 636.9 / 663.1 ms. Layout shift and blocking time were 0 in every run. Script bytes were 137813 in every run.

## Method

- 30 separate Lighthouse runs of the built page at the commit that merged the motion code (the first measurement, on the page before it, put script bytes at 0 and failed the gate on the next rebase), one `lhci collect` each, from `node scripts/lighthouse-variance.mjs` (raw per-run values in `evidence/lighthouse/runs.json`, which is not committed).
- Statistic gated on: the median of 5 runs per metric (`aggregationMethod: median`).
- Chance of a chance failure: 10000 bootstrap resamples. Each draws 5 of the 30 measured runs with replacement, takes the median, and counts how often it is over the budget. Rerun with `node scripts/lighthouse-variance.mjs --from evidence/lighthouse/runs.json`.

## What bounds the variance

Measured, not assumed. The 30 runs were taken on a laptop shared with other agents that were building and testing at the same time (load average above 20), and largest paint moved 58.7 ms (10%) between the fastest and slowest run, and 32.6 ms between the median and the p95. Layout shift, blocking time and script bytes did not move at all.

Two things explain it:

- Lighthouse's default simulated throttling does not slow the browser down. It loads the page once at full speed and computes the phone-on-slow-4G numbers from a model of that load, so most of the machine's noise is removed. The only input that varies is the timing of a localhost load.
- The page has no images or video yet and its scripts do not run long tasks under the model, so nothing shifts and nothing blocks. Zero stays zero. Script bytes are the size of the built files, so they cannot vary between runs of one build.

So today the gate fails by chance almost never: 0 of 10000 resamples went over any budget. That will not stay true. Once the page carries video and fonts, blocking time and largest paint will have real spread. Task 7.3 must rerun `lighthouse-variance.mjs` on the real page and set the budgets again from that measurement.
