# Error reporting

**Decision.** The page reports its own failures to a first-party address, `POST /api/client-error`. The Worker prints one log line per report. The owner reads the lines in Cloudflare Workers Logs. No third-party script loads, no cookie is set and nothing is written to browser storage. That needs no consent notice under the Q1 default in `docs/decisions/legal.md`, and no paid plan. Analytics is not built (see `docs/decisions/analytics.md`).

**Why this and not a hosted tool.** A hosted error tracker puts a vendor script on the page and sends the visitor's address to the vendor. That is the thing the owner wanted to avoid on the buy path. Workers Logs is already part of the Worker, so the report costs one same-origin request and the page needs no new script.

**What is reported.** Three kinds, each `{kind, message, path}`:

- `script`: an uncaught error or an unhandled promise rejection.
- `availability`: the availability read answering non-2xx, aborting or timing out. A 200 answer the page cannot parse is not reported. The page still shows "Limited places".
- `video`: an `error` event on a `<video>` or `<source>`. The message holds the file path only. No video exists on the page yet. The listener covers the ones that come.

**What is not reported.** No IP address, user agent, referrer, cookie, header, user id, screen size or timing. The path is `location.pathname`, never the query or the hash. The message is cut at the first `?` and limited to 200 characters. The page strips it before sending and the Worker strips it again. The Worker copies the three allowlisted fields and ignores every other field. It refuses a body over 2048 bytes and never echoes the body. The route exports only `POST`, so Astro answers 404 to any other method. The log line is `{"event":"client-error","kind","message","path"}` and nothing else. `observability.redactQueryString` is on in `cloudflare.config.ts`, so Cloudflare's own request log drops query strings too.

**Where the owner reads it.**

- Cloudflare dashboard, Workers & Pages, `workshop-frontend`, Observability. Filter on `client-error`.
- Live from a terminal: `cf observability tail --worker workshop-frontend`.

**Limits.** Free plan Workers Logs keeps 0.5 GB a day and 7 days of history (Cloudflare pricing page, read 2026-12-13). Free plan Workers also share a cap of 100,000 requests a day, and every report is one of those requests. A page that loops on an error could spend it. So the page sends at most three reports per page load, and the handler rejects anything oversize. A flood from a script that skips the page is not stopped here. That is the same exposure the availability address already has.

**Rule 1.** The buy link is a plain `<a href>`. The reporter is fire and forget inside `try`, uses `sendBeacon` with a `fetch` and `keepalive` fallback, and has no effect on the link. `tests/e2e/error-reporting.spec.ts` blocks the address, fails availability and throws an error, then presses the link and reaches checkout. It also does that with JavaScript off.

**Found on the way.** With `runWorkerFirst: ['/offline/*']` only, a preview answered 404 to `GET /api/availability/<slug>` and 405 to a POST, because the assets layer answered before the Worker. `/api/*` is now in `runWorkerFirst`. Whether the deployed site had the same fault is unchecked. The canary's availability check would show it.

**Proof.** `node scripts/seed-client-error.mjs` builds, serves the Worker with `astro preview`, seeds a script error and an availability 500 in a real browser, and saves the Worker's output to `evidence/8.6/worker-log.txt` with a screenshot of the page (`page.png`) and one of the log (`worker-log.png`). A copy is in `docs/evidence/8.6/`. A deployed dashboard view is not available from this session. What is proved is the line the Worker prints. That it shows in the dashboard rests on the Cloudflare docs and on `observability.enabled` in the generated Worker config.
