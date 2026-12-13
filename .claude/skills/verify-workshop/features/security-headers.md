---
summary: Covers the five headers, the page policy and the `noindex` check on the preview host.
---

# Security headers

Every page response carries five security headers, and the page's own policy refuses a script, frame or request from another origin. The rules are in `docs/decisions/security-headers.md`. Headers come from `public/_headers`, and the page policy is a meta tag Astro writes at build.

## Sub-features

- `headers-five` `Content-Security-Policy: frame-ancestors 'none'`, `Strict-Transport-Security`, `X-Content-Type-Options`, `Referrer-Policy` and `Permissions-Policy` are on `/` with their exact values.
- `headers-policy` the browser loads the page with zero policy violations and refuses an inline script and a foreign script.
- `headers-frame` another origin cannot frame the page.
- `headers-noindex` the preview host `*.workers.dev` sends `x-robots-tag: noindex, nofollow`.

## How to get to it (user POV)

- A browser loads any page and silently enforces the headers. A visitor sees nothing unless a header is wrong.
- A search engine reads `x-robots-tag` and keeps the preview URL out of results.

## Driving it with curl and Playwright

Preconditions:

- A preview is running from `SKILL.md`, Launch. For the last step the machine has internet access.

- **Local headers.** Run `curl -sI "http://127.0.0.1:$(cat evidence/server.port)/" | tee evidence/headers-local.txt`. The five headers appear once each with the values in `public/_headers`. Exit 0.
- **Browser behaviour.** Run `npm run test:e2e -- tests/e2e/security-headers.spec.ts`. It builds and serves its own preview and runs on every project of the phone matrix and on desktop. Every project passes the 8 tests (headers, policy text, zero violations, inline and foreign script refused, framing refused, GSAP, Lenis and video still work). Exit 0.
- **Preview host.** Run `curl -sI https://workshop-frontend.luisdeburnaybastos.workers.dev/ | tee evidence/headers-workers-dev.txt`. The output must contain `x-robots-tag: noindex, nofollow` and the five headers. Exit 0.

Evidence: `curl -sI` on the local preview exit 0, wrote `evidence/headers-local.txt` (five headers, no `x-robots-tag`). The spec run on all 8 projects exit 0, 64 passed (8 tests each). `curl -sI` on the workers.dev host exit 0, wrote `evidence/headers-workers-dev.txt` (all five headers and `x-robots-tag: noindex, nofollow`). Run 2026-12-13.

Re-driven 2026-12-13 (task 7.8) on a local build of `main` (`f9f5250`), Node 22.23.4, `OFFLINE=true`: `npm run test:e2e -- tests/e2e/security-headers.spec.ts --project=offline-desktop --workers=2` exit 0, 8 passed, and `phone-iphone-17` exit 0, 8 passed (the other six projects were not run). `curl -sI` on `https://workshop-frontend.luisdeburnaybastos.workers.dev/` shows all five headers and `x-robots-tag: noindex, nofollow`. The sandbox host `https://sandbox-workshop-frontend.luisdeburnaybastos.workers.dev/` shows the same five headers but `x-robots-tag: noindex` only. Table: `docs/evidence/7.8/README.md`.

## Gotchas

- Nothing in this repo sets `x-robots-tag`. `public/_headers` has no such line and the local preview does not send it. Cloudflare adds it on `*.workers.dev`. On a custom domain nothing sends it, so the check above does not cover the live domain. The deploy task must add the header itself or accept that the site is indexable.
- The page policy is a `<meta http-equiv="content-security-policy">` tag, not a header. `curl -I` shows only `frame-ancestors 'none'` under that name. Read the policy from the HTML (`curl -s <url> | grep -io '<meta http-equiv="content-security-policy"[^>]*>'`).
- The local preview runs the Workers runtime and applies `_headers`, but it is not the Cloudflare edge. The deploy note in `docs/decisions/security-headers.md` lists what to recheck on the real URL.
- The spec's Playwright WebKit may lack a decoder for the clip. The spec asserts the request and no violation, not playback.
