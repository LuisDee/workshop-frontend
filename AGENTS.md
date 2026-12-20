# Workshop Frontend: rules for agents

Goal: one page where a visitor buys entry to a dance workshop, books a private lesson, or contacts the teacher. The page must look and move like award-level work, and the payment must reach the right Stripe account every time.

The task list is `PLAN.md`. Take one task, finish it, prove it, open one pull request.

## Stack

Astro (static output), TypeScript strict, GSAP with Lenis for motion, Stripe Payment Links for payment, Cal.com for private lessons, Cloudflare for hosting. There is no login. D1 holds the payment record (events and the reconciliation run log) and the email outbox, and nothing else.

## Rules that protect the money path

1. The buy control is a plain `<a href>` to Stripe. It works with JavaScript off, with GSAP broken, and before the video loads. No script may be needed to reach checkout.
2. Workshop facts (title, date, venue, price, currency, capacity) live once, in `src/content/workshops/`. The page, the structured data and the Stripe objects are all derived from that file. Never type a price or a date anywhere else.
3. Stripe objects are created and changed only by the sync script in `scripts/`. Do not create products, prices or links by hand in the Dashboard, and do not create them through the Stripe server tools. Use those tools to read and to work in the sandbox.
4. Live Stripe keys never touch a laptop or a preview deploy. Keys come from the environment, are parsed once at the boundary, and the build fails when the key mode does not match the environment.
5. No secret is committed. `.env.example` lists names only.

## Rules that protect the look

6. `DESIGN.md` is the contract for colour, type, spacing and motion. Change the contract first, then the code.
7. Content is visible without JavaScript. Motion code adds to a finished page. It never hides content that only a script can reveal.
8. Every motion has a reduced-motion version, and every scroll scene can be frozen at a fixed progress for screenshots.

## Rules for proving work

9. A task is done when `npm run verify` passes and the evidence the task names exists under `evidence/`. "It builds" is not proof.
10. Tests assert what a visitor or Stripe can observe. Do not assert internals, and never weaken a test to make it pass. If a test looks wrong, say so and stop.
11. Drive the real page in a real browser before you claim a visual or motion change works. Use the `verify-workshop` skill once task 2.9 has created it.

12. Phone checks use Playwright's device list on WebKit (`devices['iPhone 17']` and the like), which gives the page the height a phone browser really leaves it. Never type a phone size by hand: `390x844` is the whole screen, and on 2026-12-12 a hero that passed at that size hid the dancers' faces on the owner's phone.
13. A task that adds or changes something a visitor can see or do adds or updates its file under `.claude/skills/verify-workshop/features/` and runs that journey once. The file starts with a one-line `summary:` in front matter. No shared index is edited. The first three features after the skill was written added none (2026-12-12).
14. The payment record is insert-only, and only two callers write it: the Stripe webhook and the scheduled reconciliation, both through `src/record/ingest.ts`. No code updates, deletes or replaces a row, and no route other than `/api/stripe/webhook` builds the ledger. "Who is coming" is derived from the rows, never stored as a flag.
15. A paid booking gets one confirmation email. The intent is written by a trigger in the same statement as the payment row, the log is insert-only, and a send needs a claim. Off is the default.

## What enforces each rule

A rule with nothing in the right-hand column is only text, and text gets skipped. A row that says "Nothing yet" names the task that adds the check. When you add a rule, add its row. When a check makes a mistake impossible, drop the rule.

| Rule | Enforced by |
| --- | --- |
| 1 Buy control is a plain link | `tests/e2e/buy-flow.spec.ts` on the desktop and iPhone 17 projects: with JavaScript off, with the availability address answering 500, aborting, answering garbage or never answering, and on a slow network, pressing the link reaches `/offline/checkout/<slug>`; the server HTML carries the link with its address; `check:checks` seeds a script-only link and requires the JavaScript-off test to fail. Offline mode only: the real link lands with task 6.1 |
| 2 Facts live once | Content schema fails the build on a bad file. The `lint` gate fails a price, capacity or ISO date typed in `src/` outside the content files, and the error names the content file. It does not see a price written as plain text in an `.astro` template, arithmetic such as `65 * 100`, or a date built with `new Date(2027, 0, 23)`, and no `.tsx` files exist, so those gaps stay open. `tests/unit/facts-live-once.test.ts` also fails when `src/pages`, `src/lib/seo.ts` or `src/lib/share-image.ts` type a title, venue, host, date or price from the content file, and `tests/unit/seo-build.test.ts` builds the page and compares its structured data with the content file |
| 3 Stripe objects only by the sync script | `npm run stripe:verify` (manual, sandbox only, no key in CI). The webhook endpoint is made only by `npm run stripe:endpoint`, a separate command that refuses on a machine with no readable password store; `stripe:sync` and `stripe:verify` make no endpoint call, which `tests/unit/stripe-endpoint-exit.test.ts` proves with a key refused on every endpoint call. It fails when the link's return URL differs from `sandboxUrl` in `src/content/site.json` or from `--site-url`. There is no localhost default |
| 4 No live key on a laptop or preview | Lands with task 2.3 (build fails on a mode mismatch); `npm run doctor` |
| 5 No secret committed | gitleaks in pre-commit and CI |
| 6 `DESIGN.md` is the contract | Nothing yet (no `DESIGN.md`). Planned: task 3.3 fails the build on a colour or font outside the tokens |
| 7 Content visible without JavaScript | JavaScript-off test on the sample scene. Every phase 5 section task ends with its own JavaScript-off check (`PLAN.md`), because the sections do not exist yet |
| 8 Reduced motion and freeze | Tests on the sample scene; scene registry |
| 9 Done means `npm run verify` passes | One gate list drives verify and CI. `flake`, `mutation-changed` and the two `check-the-checks` mutant shards are marked `nightly: true` in their gate files: they run nightly on `main` and on `workflow_dispatch`, not on pull requests or pushes to `main`, and a red nightly opens or updates one `nightly red` issue. `npm run verify` follows the pull request list and `npm run verify:full` runs every gate (`GATES_FULL=1 GATES_NIGHTLY=1`); a receipt is accepted with either list. The fleet board refuses `done` on a pull request with neither green checks nor a passing verify receipt. `npm run verify` writes the receipt (commit, tree, `origin/main` commit, every gate's exit code) under the git common dir, and `npm run receipt -- pr <n>` reruns the whole verify on the head merged with `origin/main` in a fresh clone and prints it. `tests/unit/receipt.test.ts`. Verify passes means every gate that reads a changed file passes; gates with unchanged inputs are reported `SKIP unchanged since <sha>`, and the receipt marks them skipped. A change to a lockfile, a config file, `scripts/`, `eslint/` or a gate file, a file no gate reads, or a push to `main` runs all gates. `node scripts/gates.mjs why <gate>` says why a gate runs |
| 10 Tests assert behaviour | Test lint rules, mutation gate on `src/lib`, `check:checks` seeded faults. The mutation gate (`mutation-changed`), `flake` and the two mutant shards run nightly on `main` and on `workflow_dispatch`, not on pull requests; `tests/unit/nightly-gates.test.ts` and two seeded faults fail when a nightly gate is dropped from the nightly or the schedule trigger is removed |
| 11 Drive the real page | No gate can see a browser session. Rule 13's check forces a feature file that names the journey, and task 7.8 drives every feature once |
| 12 Phone sizes from the device list | Lint rule on `tests/`, `scripts/`, `lab/`, `.claude/skills/` and `playwright.config.ts`; `check:checks` seeded faults for it, for a removed matrix row, for a project that changes engine and for sideways overflow on Chromium; matrix pin test; `visible-at-load` on every project |
| 13 Feature file per visible change | `check:features` gate fails a pull request that changes `src/pages` or `src/components` without touching `.claude/skills/verify-workshop/features/`, and the error names that folder. The `features-index` gate fails a feature file with no `summary:` line and shows the line to add |
| 14 Payment record is insert-only | `tests/unit/record-ledger.test.ts` runs the real migration in Miniflare and expects UPDATE, DELETE and every REPLACE form to be refused with the old row intact. `tests/unit/record-append-only.test.ts` fails when `src/` holds UPDATE, DELETE, REPLACE or DROP SQL, or when a file other than the webhook route and the scheduled reconciliation builds the ledger, or when a file other than the webhook route and the status route reads the D1 binding. `tests/unit/record-webhook.test.ts` and `record-derive.test.ts` cover signatures, retries, order and repetition, with property tests. `tests/unit/record-scope.test.ts` fails when a checkout for another product, with no workshop link or label, or in setup mode, counts as a place, or when a bare refund, dispute or payment intent changes who is coming instead of landing in `unmatched`. `tests/unit/stripe-endpoint.test.ts` runs a crash at every write of the endpoint command and two runs at once, and forbids zero endpoints and a stale secret read as in sync. `tests/unit/record-money.test.ts` fails when refunded is not the sum of the refunds that did not fail, in any delivery order. `check:checks` seeds forty-four faults named `payment record: ...` (nine on the table, the route, the webhook and the printed secret, seven in the endpoint and scope code, nine on the label test, the stored mode, the endpoint events and secret, the unmanaged endpoint and the refund fold, and five on the refund status order, the unmatched list and the endpoint address, report and repair, and fourteen on reconciliation: the rerun, the stamp on a state read, the page and insert caps, an append that throws, a run logged complete when a cap cut it, the stale boundary both ways, a record that never ran, an incomplete run, a buyer in the status answer, the run log's two triggers and a canary that passes a record not ok). The mutation gate covers `src/record/{classify,derive,webhook}.ts` nightly |
| 15 One confirmation email per paid booking | `tests/unit/email-outbox.test.ts` runs the real migration in Miniflare: the intent lands with the payment row and only once, the unique key holds, UPDATE, DELETE and REPLACE are refused on both tables. `tests/unit/email-drain.test.ts` covers one email for a repeated event, for two events of one payment, for the webhook and the reconciliation together, for two racing drains, for a stale claim and for a send the provider accepted before the call failed, and none for a refund, a dispute, another product or a payment past the age limit. `tests/unit/email-state.test.ts`, `email-render.test.ts` (escaping), `email-config.test.ts` (off by default, the catcher refused in production), `email-resend.test.ts` and `email-catcher.test.ts` cover the rest, and `tests/unit/email-wiring.test.ts` the webhook and cron. `tests/unit/record-append-only.test.ts` fails when the outbox is written outside the migration trigger and the email store. `tests/email/catcher.test.ts`, the `email-catcher` gate (`npm run test:email`, needs Mailpit), sends signed events through the real handler into a real Mailpit and reads the inbox: one message per payment, the facts equal to the content file, a hostile name arrives as text, html-check and link-check. `check:checks` seeds five faults named `email: ...`: outbox unique key removed, idempotency key varies per attempt, send without claiming first, refunded payment still sent, catcher accepted in production |
| Git: no model or tool credit | `commit-msg` hook locally, and the `check:credit` gate in CI over the pull request's commits, title and body |

## Where to look things up

Read current docs before writing from memory: the `astro-docs` server, Context7, the GSAP skills, the Stripe skills and the Cloudflare skills are installed for this project in `.mcp.json` and `.claude/settings.json`.

The owner's other repositories are not precedent for this one. Follow the field's current practice.

## Git

Conventional commits, lowercase (`feat(scope): subject`). No line that credits a model or a tool. One branch and one pull request per task.
