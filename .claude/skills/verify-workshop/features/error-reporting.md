---
summary: Covers the page reporting a script error, a failed availability read or a failed video to `POST /api/client-error`, with no query string, no visitor data, three reports at most, and the buy link working with the reporter blocked.
---

# Error reporting

The page tells the owner when something breaks. A script error, a failed availability read or a video that will not load posts one small report to the Worker, which prints one log line. Nothing is stored in the browser, no cookie is set and no third-party script loads. Sources: `src/errors/report.ts`, `src/errors/handler.ts`, `src/errors/client.ts`, `src/errors/install.ts`, `src/pages/api/client-error.ts`, `src/availability/client.ts`. The decision is in `docs/decisions/error-reporting.md`.

## Sub-features

- `report-script` an uncaught error or an unhandled rejection posts `{kind:'script', message, path}`.
- `report-availability` the availability address answering non-2xx or failing to connect posts `{kind:'availability', message, path}`. The page still shows "Limited places".
- `report-video` an `error` event on a `<video>` or `<source>` posts `{kind:'video', message, path}` with the file path only. No video exists on the page yet. The listener covers the ones that come.
- `report-allowlist` the body holds three fields. The message is cut at the first `?` and limited to 200 characters. The path is `location.pathname`, never the query or the hash.
- `report-cap` at most three reports leave one page load.
- `report-transport` `navigator.sendBeacon`, with a `fetch` and `keepalive` fallback. Both are fire and forget inside `try`.
- `report-endpoint` `POST /api/client-error` answers 204 with no body for a valid report, 400 for an invalid one, and 413 for a body over 2048 bytes. Other methods get Astro's 404, because the route exports only `POST`. The log line is `{"event":"client-error","kind","message","path"}` and nothing else.
- `report-blocked` with the endpoint aborted, the buy link still reaches `/offline/checkout/<slug>`. With JavaScript off it does too.

## How to get to it (user POV)

- The visitor sees nothing. The owner reads the lines in the Cloudflare dashboard under Workers, Observability, or with `cf observability tail --worker workshop-frontend`.

## Driving it with Playwright

Preconditions:

- No preview needed for the spec. `npx playwright test` builds and serves its own.

- **Spec.** Run `npx playwright test tests/e2e/error-reporting.spec.ts`. Exit 0 on `offline-desktop`, `firefox-desktop` and `phone-iphone-17`. Run `npx vitest run tests/unit/client-error-report.test.ts tests/unit/client-error-handler.test.ts` for the parser and the handler.
- **Journey.** `node scripts/seed-client-error.mjs` builds, previews, opens the page in a real browser, throws a script error and forces an availability 500, then saves the Worker's log lines and a screenshot under `evidence/8.6/`.

Evidence: the spec run exit 0 and `evidence/8.6/worker-log.txt` with `evidence/8.6/page.png`, from the run on 2026-12-13.

## Gotchas

- WebKit hides the body of a beacon from the network log. The spec reads it where the page calls `sendBeacon`.
- `/api/*` must stay in `runWorkerFirst` in `cloudflare.config.ts`. Without it the assets layer answers 404 or 405 before the Worker sees the request.
- A deployed dashboard view cannot be reached from a laptop session. Only the preview's stdout is proved here.
