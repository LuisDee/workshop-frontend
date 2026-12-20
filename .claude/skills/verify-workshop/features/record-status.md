---
summary: Covers GET /api/record/status, the keyless answer on whether the payment record is in step with Stripe, which the canary reads and which carries no personal data.
---

# Record status

`GET /api/record/status` judges the latest reconciliation run (`src/record/status.ts`, route `src/pages/api/record/status.ts`). A visitor never sees it. The canary reads it and goes red unless the state is `ok`.

## Sub-features

- `status-states` `never_ran` before any run, `ok` after a recent complete run with equal place counts, `drift` for unhealed facts, an incomplete run or unequal counts, `stale` once the run is older than two periods plus the grace.
- `status-no-personal-data` the body holds exactly `state, serverNow, lastRunAt, ageSeconds, stripePlaces, recordPlaces, unhealed, complete`, whatever names and emails the record holds.
- `status-unreadable` a run log D1 cannot read answers 500, never 200.

## How to get to it (user POV)

- Open `/api/record/status` on the deployed site: a small JSON object with a `state`.

## Driving it offline

- **Journey.** `npx vitest run tests/unit/record-status.test.ts tests/unit/canary.test.ts`. The route handler runs against a real D1 in Miniflare.
- Not driven in a built page: the route reads the `DB` binding, which the Astro preview does not provide. Run on 2026-12-19, handler level only.
