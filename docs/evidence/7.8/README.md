# 7.8 Feature map pass

Date driven: 2026-12-13. Local: build of `main` at `f9f5250` (branch `task/7.8-feature-map`), Node 22.23.4, `OFFLINE=true`, preview on port 4388. Sandbox: `https://sandbox-workshop-frontend.luisdeburnaybastos.workers.dev`, which serves the open PR 81 page, not `main`. Desktop is `offline-desktop` (Chromium 1440), phone is `phone-iphone-17` (WebKit, Playwright device list). Two of the eight matrix projects only; the other phone profiles ran in `drive.mjs` and `scene.mjs`.

| Feature file | Date driven | Local main (desktop / iPhone 17 WebKit) | Sandbox preview | Result | Drift fixed |
| --- | --- | --- | --- | --- | --- |
| accessibility | 2026-12-13 | FAIL / FAIL: 4 of 39 and 4 of 39 fail `target-size` on `/faq/`, `/privacy/`, `/refund/`, `/terms/` | n/a on preview: spec builds its own server | FAIL, page fault | Spec count, evidence and an open-fault gotcha |
| availability | 2026-12-13 | unit only: 58 passed | n/a on preview: `/api/availability/<slug>` answers 404 on the PR 81 build | PASS (unit) | Evidence line |
| buy-flow | 2026-12-13 | 35 passed / 35 passed | n/a on preview: offline-only `/offline/checkout/<slug>` answers 404 | PASS | Evidence line |
| contact | 2026-12-13 | 2 passed / 2 passed | n/a on preview: spec builds its own server | PASS | Evidence line |
| failure-drills | 2026-12-13 | 5 passed, 1 skipped / 5 passed, 1 skipped | n/a on preview: drills route a local server | PASS | Evidence line |
| hero-lab | 2026-12-13 | `lab.mjs` on the Vite lab: 24 PASS (all variants, all profiles) | n/a on preview: lab is a local Vite app | PASS (screenshots not looked at) | Evidence line |
| images | 2026-12-13 | unit only: 18 passed, scratch render not rerun | n/a on preview: needs a scratch copy | PASS (unit) | Evidence line |
| media-command | 2026-12-13 | `media:check` and `media` exit 0, 0 loops | n/a on preview: ffmpeg command | PASS (check and empty run) | Evidence line |
| offline-checkout | 2026-12-13 | 10 passed / 10 passed | n/a on preview: offline-only route 404 | PASS | Evidence line |
| page-shell | 2026-12-13 | 91 passed / 76 passed, 15 skipped | `drive.mjs` on the PR 81 page: see placeholder. `/thanks/`, `/cancelled/` 200 (the slash-less forms 307), `/faq/`, `/refund/`, `/privacy/`, `/terms/` 404 | PASS local | Footer line (FAQ added, 404 note removed, `/faq/` in journey), spec counts |
| placeholder | 2026-12-13 | `drive.mjs --target all` 8 PASS | `drive.mjs --target all` 8 FAIL: upper-case `h1` text vs title, console noise (WebKit video controls, a 404 on `/api/availability/...`) | PASS local; preview is the PR 81 page | Evidence line records the preview result |
| policy-pages | 2026-12-13 | 27 passed / 27 passed | n/a on preview: the four pages answer 404 on the PR 81 build | PASS | Evidence line (names the `target-size` fault) |
| scroll-scene | 2026-12-13 | `scene.mjs` 32 PASS; `motion.spec.ts` 4 / 4 passed; filmstrip not rerun | n/a on preview: scene hooks are on the sample page | PASS | Evidence line |
| search-sharing | 2026-12-13 | curl and Node journey: head, Event, `/og.png`, robots, sitemap all as expected; 41 unit tests passed | `/`, `/og.png` (200 `image/png`), `/robots.txt`, `/sitemap-index.xml` 200 | PASS | File rewritten into the four sections with a runnable driving section |
| security-headers | 2026-12-13 | 8 passed / 8 passed (other six projects not run); `curl -I` shows the headers | five headers present; `x-robots-tag: noindex` only. `workshop-frontend...workers.dev` shows `noindex, nofollow` | PASS | Evidence line with both hosts |
| status-pages | 2026-12-13 | 17 passed / 17 passed | `/thanks/` and `/cancelled/` 200; `/thanks`, `/cancelled` 307 to the slash form | PASS | Evidence line |
| workshop-block | 2026-12-13 | 30 passed / 30 passed | n/a on preview: states are offline pages (404 there) | PASS | Evidence line |
| sound-button (new) | 2026-12-13 | n/a on main: no `[data-sound]` | desktop Chromium and iPhone 17 WebKit: muted until pressed, Enter and Space toggle, label and `aria-pressed` follow, hidden with JavaScript off | PASS on the PR 81 page | New file, says it is not on `main` |
| early bird | not driven | not driven | not driven | `pending PR 86` | No file written |

Private lessons: dropped, no file. FAQ and policy pages: covered by `policy-pages.md`.

## Faults

1. Policy and FAQ pages fail axe `target-size`. Route `/faq/`, `/privacy/`, `/refund/`, `/terms/`; profiles `offline-desktop` and `phone-iphone-17`. The inline `mailto:hello@example.com` and `wa.me` links in the contact text measure 79x19 and 75x19 px (desktop Chromium and iPhone 17 WebKit both), below the 24 px floor. `accessibility.spec.ts` reports 4 failures on each project. `policy-pages.spec.ts` passes, because its axe run does not use `target-size`. Tests are right, page is wrong; nothing was weakened. Screenshots (`/faq/`, scrolled to the contact block): `docs/evidence/7.8/fault-faq-target-size-phone-iphone-17.png`, `docs/evidence/7.8/fault-faq-target-size-desktop-chromium-1440.png`.

Observations that are not faults of `main`: the sandbox preview is the PR 81 page, so `drive.mjs` fails there on upper-case `h1` text and a 404 for `/api/availability/beginner-heels-workshop`; the sound button label lags `muted` by one `volumechange` tick; offline sitemap lists `/offline/...` pages (see `search-sharing.md`).

## Unreachable

- Preview: `/faq`, `/refund`, `/privacy`, `/terms`, `/api/availability/<slug>`, `/offline/checkout/<slug>` all 404 (tried with curl, with and without a trailing slash). Offline-only routes, lab, media and specs that build their own server are `n/a on preview`.
- `scene.mjs`, `lab.mjs`, security-headers on the other six projects, filmstrip and the scratch renders were not run against the preview or not rerun.

## Commands

Exit codes read from the shell. Logs are in the scratch directory, not committed.

| Command | Exit |
| --- | --- |
| `npm run doctor` (Node 25.6.1 first: FAIL on `node`, fixed with `fnm use 22.23.4`; then all PASS) | 1, then 0 |
| `npm run build` (twice, the second on Node 22.23.4) | 0, 0 |
| `astro preview --port 4388 --host 127.0.0.1 --ignore-lock` (started, then stopped by pid; port free) | n/a |
| `node .claude/skills/verify-workshop/drive.mjs --origin http://127.0.0.1:4388 --target all --out <scratch>` | 0 (8 PASS) |
| `npm run test:e2e -- tests/e2e/security-headers.spec.ts --project=offline-desktop --workers=2` | 0 (8 passed) |
| same, `--project=phone-iphone-17` | 0 (8 passed) |
| `npm run test:e2e -- tests/e2e/accessibility.spec.ts --project=offline-desktop --workers=2` | 1 (35 passed, 4 failed) |
| same, `--project=phone-iphone-17` | 1 (34 passed, 4 failed, 1 skipped) |
| `npm run test:e2e -- tests/e2e/contact.spec.ts` on both projects | 0, 0 |
| `npm run test:e2e -- tests/e2e/shell.spec.ts` on both projects | 0, 0 |
| `npm run test:e2e -- tests/e2e/status-pages.spec.ts` on both projects | 0, 0 |
| `npm run test:e2e -- tests/e2e/policy-pages.spec.ts` on both projects | 0, 0 |
| `npm run test:e2e -- tests/e2e/workshop-block.spec.ts` on both projects | 0, 0 |
| `npm run test:e2e -- tests/e2e/offline-checkout.spec.ts` on both projects | 0, 0 |
| `npm run test:e2e -- tests/e2e/failure-drills.spec.ts` on both projects | 0, 0 |
| `npm run test:e2e -- tests/e2e/buy-flow.spec.ts` on both projects | 0, 0 |
| `npm run test:e2e -- tests/e2e/motion.spec.ts` on both projects | 0, 0 |
| `node .claude/skills/verify-workshop/scene.mjs --origin http://127.0.0.1:4388` | 0 (32 PASS) |
| `npx vitest run tests/unit/availability.test.ts tests/unit/availability-route.test.ts` | 0 (58) |
| `npx vitest run tests/unit/seo.test.ts tests/unit/seo-build.test.ts tests/unit/share-image.test.ts` | 0 (41) |
| `npx vitest run tests/unit/image-sync.test.ts tests/unit/image-schema.test.ts tests/unit/images-budget.test.ts` | 0 (18) |
| `npm run media:check`, `npm run media` | 0, 0 |
| `(cd lab && npm install)`, `cp lab/.env.example lab/.env`, `(cd lab && npm run dev)` (stopped by pid) | 0 |
| `node .claude/skills/verify-workshop/lab.mjs --origin http://127.0.0.1:5199 --out <scratch>` | 0 (24 PASS) |
| `curl -s` head, `/og.png`, `/robots.txt`, `/sitemap-0.xml`, `-sI /` on the local preview | 0 |
| `node .claude/skills/verify-workshop/drive.mjs --origin https://sandbox-workshop-frontend.luisdeburnaybastos.workers.dev --target all --out <scratch>` | 1 (8 FAIL, see above) |
| `curl` on the sandbox `/`, `/faq`, `/refund`, `/privacy`, `/terms`, `/thanks`, `/cancelled` (and slash forms), `/robots.txt`, `/sitemap-index.xml`, `/og.png`, `/api/availability/<slug>`, `-sI` on both workers.dev hosts | 0 |
| sound-button script (Playwright, `buildProfiles`) on the sandbox preview, run three times, the last with 500 ms waits | 0 |
| fault screenshot script (Playwright, `buildProfiles`) on the local preview | 0 |
| `npm run features:index:check` | 0 (`18 features, 0 problems`) |
