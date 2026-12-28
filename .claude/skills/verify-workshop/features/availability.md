---
summary: Covers `GET /api/availability/<slug>`, with places left, sold out, closed by hand, unknown on any failure, the 30 second cache and no key in the answer.
---

# Availability endpoint

`GET /api/availability/<slug>` tells the page how many places are left, or that it does not know. The page applies the selling tier regardless of clock skew and ignores older server timestamps. The freshness check only controls the sellout line and follow links. Sources: `src/pages/api/availability/[slug].ts`, `src/availability/handler.ts`, `src/availability/read.ts`, `src/availability/types.ts`.

## Sub-features

- `availability-known` a workshop with a Payment Link answers 200 `{kind:'known', limit, count, left, soldOut, readAt, tier?}`, with `left = max(0, limit - count)` and `soldOut = count >= limit`. The response header `cloudflare-cdn-cache-control` is `public, max-age=30`.
- `availability-tier` a sellable answer names `early` or `standard` when available. No early count or address is public. A full link cannot sell even if still marked active. A handover awaiting settlement answers unknown.
- `availability-sold-out` only the whole pool running out gives a known answer with `soldOut: true` and `left: 0`. It omits the tier.
- `availability-closed` the last available link closed by hand (`active=false`, count below the limit) answers 200 `{kind:'closed', readAt}` with the same 30 second cache. The page reads it as sold out (owner decision, sheet Q37, 2026-12-13). No public link for this workshop answers unknown.
- `availability-unknown` an unknown slug, a missing key, Stripe down, a timeout and malformed data each answer 200 `{kind:'unknown'}` with `cloudflare-cdn-cache-control: no-store`, and one log line `{"event":"availability","outcome":"unknown","reason":...}`.
- `availability-no-secrets` neither the body nor the log holds the Stripe key.
- `availability-offline` with `OFFLINE=true` it answers from the fake, seeded from the workshop file: `count` 0 and `limit` equal to the file's capacity.

## How to get to it (user POV)

- The visitor never types this address. The page script uses it to update both prices and links or show Sold out. The page prints no inventory count.
- The buy control stays a plain link and does not depend on this endpoint.

## Driving it with Playwright

Preconditions:

- A preview is running from `SKILL.md`, Launch, built with `OFFLINE=true`.

- **Spec.** Run `npx vitest run tests/unit/availability.test.ts tests/unit/availability-route.test.ts`. Exit 0. These drive the handler with a fake reader and a fake `context.cache`, so they cover every failure, the cache lifetime and the timeout.
- **Journey.** With the preview on your own port, `curl -si <preview>/api/availability/beginner-heels-workshop` and `curl -si <preview>/api/availability/no-such-workshop`. The first is 200 with a known body and `max-age=30`. The second is 200 with `{"kind":"unknown"}` and `no-store`.

Evidence: the spec run exit 0. The journey ran once on 2026-12-13 against an `OFFLINE=true` preview on port 4412. `docs/evidence/6.6/availability-endpoint.txt` holds the sandbox run with the restricted key, a wrong key and the offline run.

Re-driven 2026-12-13 (task 7.8) on a local build of `main` (`f9f5250`), Node 22.23.4, `OFFLINE=true`: `npx vitest run tests/unit/availability.test.ts tests/unit/availability-route.test.ts` exit 0, 2 files, 58 tests. The sandbox preview serves the PR 81 page, which has no `/api/availability/<slug>` (404), so the live route is not driven there. Table: `docs/evidence/7.8/README.md`.

## Gotchas

- `astro preview --ignore-lock` stays in the foreground. Start it in the background and stop it by its own PID.
- An `OFFLINE=true` preview without `STRIPE_SECRET_KEY` prints `Missing required secrets` and still serves the fake.
- A sandbox run needs `STRIPE_ACCOUNT_ID` set to the account pinned in `src/env/guard.ts`, and the key in a mode 600 `.dev.vars` that you delete afterwards. Never print the key.
- A POST to the route answers 404, which is expected: only GET exists.
