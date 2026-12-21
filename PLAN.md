# Plan

Goal: one page where a visitor buys entry to a dance workshop. Secondary: book a private lesson, contact the teacher. The page must look and move like award-level work, and every payment must reach the right Stripe account.

We are building blind. There is no brand, footage, dance style or Stripe account yet. Everything specific to the teacher lives in content files and design tokens, so replacing the placeholders is a data change (task 8.1).

## Open questions and the defaults in use

The owner answers these. Until then agents use the default and do not ask again.

| # | Question | Default in use | What the answer changes |
|---|---|---|---|
| Q1 | Seller's country and currency | California, United States, USD (owner, 2026-12-12) | Stripe account country, payment methods, tax, legal text |
| Q2 | Brand name and dance style | Heels (owner, 2026-12-12). Brand name not set: the page leads with the workshop title | Design direction, copy, footage |
| Q3 | First workshop facts | From the teacher (2026-12-12), corrected by the owner (2026-12-19 to 2026-12-21): "Beginner Heels Workshop", hosted by Deja and Steph. Saturday 23 January 2027, 1 PM to 5 PM Pacific time, at Mihran K Studios, 135 N Victory Blvd, Burbank, CA 91502. Prices $50 early bird and $65 standard; 55 places. | Content file only |
| Q4 | Stripe account | Owner's sandbox, account `acct_1UlmcvDGJ9tJxXeB` (pinned for every non-production environment). Live waits for the teacher's account. The sandbox restricted key (`workshop-dev`) is in `pass` at `stripe/workshop/sandbox-restricted`; scripts read it from there at run time and it is never written to a file | Tasks 8.2 and 8.4 |
| Q5 | Footage | Real footage is coming later. Until then licensed dance stock clips | Task 1.5, hero variants |
| Q6 | Git host and remote | GitHub, `LuisDee/workshop-frontend`, private (owner, 2026-12-12) | Task 2.11 needs a remote for CI |
| Q7 | Private lessons | Out of scope for now (owner, 2026-12-12). Task 1.3 recorded the tool choice in `docs/decisions/booking.md` for later | Task 6.10 is deferred |
| Q8 | Who edits content after launch | The teacher, by asking Claude: a GitHub connector limited to feature branches opens a pull request that changes content files, CI proves it, then it merges (task 8.8). No CMS | Content schema must be editable by a non-developer through an agent |
| Q9 | Languages | English only | Content schema |
| Q10 | Domain | None yet | Task 8.3 |
| Q24 | Legal defaults | Owner accepted the defaults in `docs/decisions/legal.md` (2026-12-12): full refund up to 7 days before and none after, full refund if the seller cancels, required waiver checkbox at payment, Instagram shown, no WhatsApp (owner 2026-12-20), no postal address | Refund, terms and privacy pages; one Checkout setting |
| Q25 | Cloudflare plan | Free plan for now (owner, 2026-12-12). Revisit terms 2.2.1(h) before launch | Task 8.1 |
| Q26 | GitHub plan | Owner has a paid plan, so branch protection works on the private repository | Task 8.8c |

## Launch list (owner, 2026-12-13)

The owner cut the plan to what launch needs. Everything else open below is parked until after the first workshop sells, and its line says so. Do not start a parked task.

Built by agents:

- 3.1g Front page merged (pull request 81).
- 6.15 Early bird link merged (pull request 86).
- 2.23 Flake and mutation checks nightly.
- 7.8 Every feature driven once (pull request 87).
- 8.6 Error reporting. Analytics is a written option list only.
- `main` green.

Needs the owner:

- Venue street address. The page stays in draft without it.
- Whether the current front page is the final design (Q33). If yes, 3.1 to 3.4, 5.2, 5.4 and 5.9 are dropped.
- Refund, privacy and terms text (8.1).
- The teacher's Stripe account activated (8.2), a domain (8.3), one real purchase and refund (8.4).

## Architecture

- **Site.** Astro, static output, TypeScript strict. One server endpoint for availability, deployed on Cloudflare.
- **Payment.** A Stripe Payment Link. The buy control is a plain link. Stripe hosts the checkout and holds the attendee list. It emails a receipt only once "Successful payments" is switched on and the business support details are set (task 8.2); a sandbox never sends one. Confirmed facts and their sources are in `docs/decisions/stripe.md`.
- **Capacity.** The Payment Link's payment limit, with quantity fixed at 1.
- **Early bird.** One link at the full price, a coupon for the difference with `redeem_by` at the deadline, a promotion code, and a buy link carrying `prefilled_promo_code` until the deadline (`docs/decisions/early-bird.md`). Stripe enforces the deadline; the page only chooses which price to show. One link keeps one cap for both prices.
- **Private lessons.** A Cal.com embed with a plain-link fallback.
- **Contact.** Email (if the owner gives one) and Instagram links. No WhatsApp (owner, 2026-12-20). No form.
- **Motion.** GSAP (SplitText, ScrollTrigger) and Lenis, added on top of a page that is complete without them.
- **One small database, a payment webhook, no login (owner 2026-12-19, task 6.17).** The webhook writes every payment event to an insert-only table, and the list of who has paid is read from it. Design: `docs/decisions/payment-record.md`.

Every outside dependency sits behind one module with two implementations, the real one and an offline double (task 2.5). The whole site runs and is tested with the network off.

## Test strategy

### What must not break, in order

| # | Critical piece | What proves it |
|---|---|---|
| 1 | Money path: buy, pay, confirmed | Stripe states that hosted Checkout resists automation, so the proof is layered: every flow automated against the fake (6.7); the real link's price, product, account and settings asserted through the API (6.4); one trial of a browser run through sandbox Checkout, kept nightly only if it proves stable (6.8); otherwise a recorded manual run before each release, then the API check that the session is paid for the expected amount, currency, link and account |
| 2 | Routing: the money lands in the right account | Account id pinned per environment and asserted at build, in the drift check and in the canary (2.3, 6.4, 8.5). One real purchase and refund at launch (8.4) |
| 3 | Stripe objects match the content file | Sync script is the only writer and is idempotent (6.3). Drift check compares Stripe to the file (6.4) |
| 4 | Test and live never mix | Key-mode guard fails the build (2.3) |
| 5 | Sold-out is true | Pure availability function under property and mutation tests (6.1), endpoint failure tests (6.6), cap experiment in the sandbox (6.9) |
| 6 | The page sells when things fail | Buy works with JavaScript off, GSAP blocked, video blocked, endpoint down (7.4) |
| 7 | Facts agree everywhere | Page, structured data and Stripe product all derive from one file; tests compare them (5.10, 6.4) |
| 8 | Private lessons and contact | Offline double plus a contract check against the real Cal.com link (6.10); link format tests (5.6) |
| 9 | Speed and access | Lighthouse budgets and axe in CI (7.2, 7.3) |
| 10 | Look and motion | Screenshot baselines with motion frozen, filmstrips per scene, independent review (3.4, 2.10, 7.7) |

### Offline doubles

| Dependency | Real | Offline double | What keeps the double honest |
|---|---|---|---|
| Stripe API | Stripe SDK with a restricted key | Small stateful fake covering only the calls we make | One contract suite runs against both the fake and the sandbox (6.5). Fixtures are recorded from the sandbox, never typed by hand |
| Hosted Checkout page | checkout.stripe.com | Local fake page with success, decline, cancel, expired and sold-out paths | Sandbox run asserts the real page shows the same name, amount and currency (6.8) |
| Cal.com embed | Cal.com | Local stub page | Contract check on the real booking link (6.10) |
| Video and fonts | Self-hosted files | Small fixture clip, same code path | Media budget check (4.1) |
| Clock | System time | Playwright clock and injected `now` in pure functions | Property tests across time zones (6.1) |

The official `stripe-mock` is stateless and its README says it is for basic sanity checks only, so it cannot stand in for capacity or sold-out behaviour. That is why the fake is ours, kept small, and checked by the contract suite.

### Gates that stop weak tests

A study of 86,156 agent-written test patches found 80.2% had weak or no real assertions, and benchmarks show agents rarely test what must not happen. Coverage does not detect this. These gates do, and each is a failing check, not advice.

1. **Mutation score.** StrykerJS with the Vitest runner plants bugs in `src/lib/**` and the endpoint. The build fails under the threshold. Incremental on pull requests, full nightly (2.7).
2. **Sabotage suite.** A folder of known bugs as patches (wrong price on the page, broken buy link, wrong account id, sold-out state removed). `npm run sabotage` applies each and the end-to-end suite must go red. Every feature task adds at least one patch (2.8). This is mutation testing for the browser layer.
3. **Property tests.** fast-check for money, dates and availability, so cases are generated, not hand-picked (6.1).
4. **Lint rules on tests.** eslint-plugin-playwright and the Vitest plugin: no sleeps, no `only`, no test without an assertion, no conditional assertions (2.6).
5. **Flake gate.** New and changed specs run 20 times with no retries. One failure fails the build (2.6, 7.5).
6. **Negative cases required.** Each feature's tests include what must not happen: declined card, cancelled checkout, sold out, wrong-mode key, endpoint down.
7. **Failing-first evidence.** Each pull request shows the new test failing before the change and passing after.
8. **One toolset.** Tests are TypeScript in Vitest or Playwright. No ad hoc scripts in other languages. Check scripts live in `scripts/` and are tested themselves.
9. **Independent review.** A model from another vendor reviews the tests against rule 10 of `AGENTS.md` before merge (7.7).

## Design direction

Research found very few award-listed dance sites, so the direction borrows from poster, sport and type-foundry work. Three candidates, built side by side in task 3.1:

1. **Stacked Poster (recommended).** Giant condensed words at tight leading carry the page, so it is loud even with stand-in footage. Ink `#0E0E0E`, paper `#F2EFE6`, signal `#FF3B1F` for the buy button and one word per screen. Anton and Inter, both open licence. Lines mask up from below, one word skewed, marquee strips between chapters. Uses only transform and mask motion, which is cheap on phones.
2. **Field Film.** Raw footage on black and white, with the video showing through one giant word. Needs strong footage.
3. **Specimen Flood.** One saturated colour across the page and a variable-font word that changes weight and width with scroll.

The palettes are proposals, not taken from a source site. Reference sites to study in task 1.4: champions4good.club, matvoyce.tv, podium.global, solk.com, kingoholi.com, klim.co.nz, yes-dancebiennale.dk, and the Codrops piece "Choreographing Kinetic Typography on Scroll".

Dropped as too costly on phones: scroll-scrubbed frame sequences and WebGL distortion.

## Tasks

Each task is one branch and one pull request. "Done when" is the proof. Tasks in the same phase can run in parallel unless "Needs" says otherwise.

### Phase 1: decisions and research

- [x] **1.1 Confirm the Stripe design from Stripe's own docs.** Payment Link limit behaviour, fixed quantity, success URL, sandbox versus test mode, the restricted key permissions each script needs. Done when: `docs/decisions/<topic>.md` records each answer with its doc URL.
- [x] **1.2 Confirm hosting.** Cloudflare Workers static assets or Pages for Astro today, the adapter, the per-file size limit, free-plan terms for commercial use, how headers are set. Done when: recorded in `docs/decisions/<topic>.md` with URLs.
- [x] **1.3 Confirm Cal.com.** Paid bookings on the free plan, the HTML embed, an API to read event types, connecting Stripe in sandbox. Done when: recorded with URLs.
- [x] **1.4 Design survey.** Open each reference site in a real browser at 390 and 1440 wide. Done when: screenshots and a note per site (what to take, what to reject) are in `evidence/design-survey/`.
- [x] **1.5 Placeholder media.** Two or three stock dance clips whose licence allows commercial use. Done when: clips are in `media/source/` with each licence URL in `media/LICENCES.md`.
- [x] **1.6 Legal baseline.** What a workshop sale page must show for the Q1 default (seller identity, refund terms, privacy). Done when: assumptions are listed in `docs/decisions/<topic>.md`, marked for the owner.

- [x] **1.7 Early-bird price design.** One workshop, one cap, two prices by date (50.00 until 1 January 2027, then 65.00). Settle from Stripe's docs how to do this without splitting the payment limit across two links: a coupon with `redeem_by` and a prefilled promotion code on one Payment Link, against two prices or two links. Done when: `docs/decisions/early-bird.md` names the design, what Stripe enforces by itself at the deadline, what the page must do, and the changes to tasks 2.4, 6.1, 6.3 and 6.4.

### Phase 2: foundation and hardening

- [x] **2.1 Scaffold.** Astro with the Cloudflare adapter, TypeScript strict, npm, Node version pinned. Done when: `npm run build` passes on a clean clone.
- [x] **2.2 Static checks.** ESLint (Astro and strict typescript-eslint), Prettier, `astro check`. Done when: `npm run lint` and `npm run typecheck` pass and fail on a seeded error.
- [x] **2.3 Environment boundary.** `astro:env` schema, parsed once. Guard: production refuses test keys, everything else refuses live keys (`sk_`, `rk_` and `pk_` prefixes all checked), and the Stripe account id, read from the account call, must equal the pinned id. `.env.example` with names only. Done when: tests show the build failing for each wrong combination.
- [x] **2.4 Content schema.** Collections for workshops (slug, title, hosts, start with zone, duration, venue, price in minor units, currency, optional early-bird price in minor units with its deadline (zone name, the last early instant), what-to-expect list, tone line, capacity, Stripe lookup key, status) and site (name, contact links, booking link). Placeholder content from Q2 and Q3. Done when: a table of invalid files is rejected by tests, including a deadline without a zone and an early price not below the price. A deadline in the past is valid: the site outlives it.
- [x] **2.5 Ports and offline mode.** `payments` and `booking` modules, each with a real and an offline implementation, chosen by one environment flag. `npm run dev:offline`. Needs: 2.3. Done when: an end-to-end test with all outside requests blocked loads the page and records zero blocked requests.
- [x] **2.6 Test runners and test lint.** Vitest with `@fast-check/vitest`; Playwright projects for offline desktop, offline phone (WebKit) and sandbox; traces and video on; axe; eslint-plugin-playwright and the Vitest plugin with the rules in gate 4; changed specs repeat 20 times. Done when: a seeded sleep, a seeded `only` and a seeded assertion-free test each fail lint.
- [x] **2.9b Verification skill, widened.** Assign with `+maintain-verification-skill,+create-verification-skill`. Follow `~/.claude/skills/maintain-verification-skill/SKILL.md` on `.claude/skills/verify-workshop/`: drive on the phone matrix as well as desktop (needs 2.6c), add feature files for the frozen scroll scene and filmstrips, the security headers, the hero lab and the media command, add the `features/README.md` index, and run each journey once. Done when: every feature file's journey has been run and its evidence named.
- [x] **2.13 Make the unenforced rules enforce themselves.** Assign with `+correct,+principle-encode-lessons-in-structure`. Follow `~/.claude/skills/correct/SKILL.md` on the table in `AGENTS.md` ("What enforces each rule"): for each row that says nothing, add the highest-level check that works (architecture, then types, then a lint whose error names the fix, then a test), prove it fails on the mistake, and update the row. Start with: a commit-message hook and CI check for credits, a check that a price or date literal appears only under `src/content/`, and a check that a pull request touching `src/pages` or `src/components` touches `.claude/skills/verify-workshop/features/`. Done when: every row names a check or says why none can exist.
- [x] **2.8b Sabotage, widened.** Found by 2.8: content hidden with `opacity: 0` until a script runs passes the JavaScript-off test. Make the visible-without-script check assert what a visitor sees (opacity and clipping as well as visibility), add that patch to `scripts/sabotage/`, and pin `sabotage` in the gate-manifest test from 2.11b so removing the gate fails. Needs: 2.8, 2.11b.
- [x] **2.14 One fleet check.** `fleet-check` runs the compliance report, the token report (panes and the overseer, listed apart), idle detection and the board sync, and prints a short summary that ends in the items needing an overseer decision (empty when none); `fleet-check --wait` returns only when that list is not empty. Brief: `2.14.md`. Fleet tooling is built by panes and reviewed by the overseer (owner, 2026-12-13).
- [x] **2.17 Stop pull requests colliding and the laptop drowning.** Part (b) merged in PR 56 (two machine-wide slots for heavy scripts); (a) assigned as 2.17a; (c) is in PR 29. Two causes found on 2026-12-13. (a) Every pull request appends to the same lists (`scripts/gates.mjs`, the lint config, `check-the-checks.mjs` faults), so any two conflict and each merge forces a rebase: give each list a shape where additions do not touch the same lines (one file per gate or fault, discovered by folder). (b) Seven worktrees running `verify`, `check:checks`, mutation and the full end-to-end suite at once drove the laptop to load 180 with 21 GB of swap and froze the terminal: a machine-wide limit of two heavy runs (a lock the heavy npm scripts take), and Playwright workers capped locally. Done when: two branches that each add a gate merge without conflict, and four heavy runs started together finish with at most two running at any moment. (c) The slow CI faults are split by hand into three jobs with about two minutes of headroom, and PR 29 tipped one over 10 minutes again the same night: split by measured duration (or one job per fault file) so a new fault cannot push a job over. Done when: adding a 90-second fault to any fault file leaves every job under 8 minutes.
- [x] **2.18 Work without hosted CI (owner, 2026-12-13: the Actions minutes are spent and will not be extended).** Local proof is the gate. (a) `npm run verify` writes a receipt (commit, tree hash, gate list, each gate's exit code, time) that cannot be produced without running the gates; (b) the fleet board accepts `done` on a receipt for the pull request's head commit merged with current `origin/main`, and refuses one for any other commit; (c) the overseer's merge check reruns verify in a clean clone and compares receipts; (d) AGENTS.md rule 9's row and every 'CI' wording are updated; the workflow file stays in the repo, disabled, with a comment on how to turn it back on and the three cost fixes (skip docs-only pushes, fold the one-minute jobs, slow jobs only on changed files). Done when: a `done` post with a receipt for a stale commit is refused, and a receipt edited by hand fails the check.
- [x] **2.21 Run only the gates a change can affect.** Each gate declares its input files and is skipped when none changed. A push to main runs everything. Brief: fleet `briefs/2.21.md`.
- [x] **2.20 Features index without merge conflicts.** The hand-kept list in the verify-workshop features README conflicts on every merge. Brief: fleet `briefs/2.20.md`.
- [x] **3.1g E4 as the temporary front page, deployed to the sandbox preview (owner, 2026-12-13).** Brief: fleet `briefs/3.1g.md`.
- [x] **3.1h Intro video: sound on by default, no custom sound button (owner, 2026-12-14).** Brief: fleet `briefs/3.1h.md`.
- [x] **3.1i Front page laid out for laptop windows (owner, 2026-12-19).** From 1024 px wide the buy band leads with what the buyer pays today beside the facts, the intro video sits beside its copy, and What to expect is a rail of six rows. The phone band gains the same Pay today line. Pull request 102. Brief: fleet `briefs/3.1i.md`.
- [x] **2.22 Main is red after 2.21, and the flake gate is too slow.** `tests/unit/affected.test.ts` and `gates-ci.test.ts` fail on a push to `main` because `GATES_FULL=1` leaks into the tests. Then split the flake gate across parallel CI jobs. Brief: fleet `briefs/2.22.md`.
- [x] **2.23 Flake and mutation checks move off pull requests.** Owner, 2026-12-13: they run nightly on `main` and on demand before launch; every other gate stays on each pull request. A red nightly opens an issue. Done when: a pull request has no flake or mutation job, and one full nightly run is linked.
- [x] **2.24 Phone check finishes well inside its time limit (overseer, 2026-12-14).** After the front page merged the phone check took 35 to 45 min against a 45 min limit. Split into seven parallel jobs of 3 to 10 min, same 2036 tests on 11 projects. PR 92.
- [x] **2.25 Filmstrip stability: two runs give the same sheets (overseer, 2026-12-19).** The availability line changed from "Limited places" to "50 places left" when its fetch answered, so a tile taken before the answer differed from one taken after. The page now sets `data-read` on that line after its first answer and the filmstrip waits for it. Same 30-run test on hosted CI: 17 of 30 failed before, 0 of 30 after.
- [x] **2.26 Error report flake on WebKit (overseer, 2026-12-19).** WebKit sent the error beacon's Blob body empty, so the server answered 400 on about 5 runs in 600. The beacon now sends a string body. Proof: hosted run 50526615359, 600 of 600. PR 97.
- [x] **2.27 Nightly flake shards finish inside their time limit (overseer, 2026-12-20).** The nightly flake check had not finished since 14 Dec because one or two of its 8 shards hit the 60 minute limit. It now runs as 20 shards cut by cost, with a price per test for each browser project and a price per run for each heavy unit file. Same tests, same projects, 20 repeats and no retries. Two hand runs finished with the slowest shard at 31.0 and 32.8 minutes. If the weights cannot be computed the shards are cut by equal count and the log says so.
- [x] **2.28 The pane gate counts claude on Opus as a reviewer seat (overseer, 2026-12-19).** The owner allowed claude as a secondary reviewer while Codex and agy are out of quota. The gate `comply` accepts `claude -p` with `--model opus` in any flag order, and the fleet skill states the seat order: Codex, agy, then claude. PR 98.
- [x] **2.29 The nightly mutation gate is green for the right reason (overseer, 2026-12-20).** On hosted CI `derive.ts` scored 87.22 and `webhook.ts` 60.66, under the break of 90, and `render.ts` fell to 84.54 after the generation stamp landed. New tests pin the behaviour the surviving mutants changed, and the seeded price fault is caught again. Scores on hosted run 50567904265: price 100, classify 99.24, derive 96.23, webhook 96.23, render 98.97, plan 94.52, apply 90.08. Thresholds are unchanged. The newer payment record files are not in the gate yet, which is task 2.30.
- [x] **2.30 The nightly mutation gate covers the newer payment record files (overseer, 2026-12-20).** The gate skipped the files that reconcile, report status, read attendees and write to D1. Nine are now measured: `ingest`, `reconcile`, `status`, `status-handler`, `scheduled`, `d1-ledger`, `d1-run-log`, `reader` and `attendees-render`. Scores on hosted run 50575794224 run from 94.44 to 100 and the break stays 90. The content glob moved to `src/record/content-files.ts` because Stryker rewrote its string and the test run failed to parse. `attendees-cli`, `cron`, `events`, `ledger`, `row` and `run-log` stay out as a wrapper, a constant and types. Open: Stryker scores a timeout as killed, so a per-file timeout cap in the gate script is still to do.
- [x] **2.31 The heavy-slots test no longer depends on runner speed (overseer, 2026-12-20).** The first nightly flake check to finish, run 50600815777, failed `tests/unit/heavy-slots.test.ts` once in 20 repeats. The slot code was right. The test held each worker for 700 ms from its own start, so on a slow runner the last two runs started after the first two had finished and nobody waited. Workers now hold on a gate file until two runs hold slots and two say they wait. The test requires exactly two waiting runs, each naming a run that held a slot. 200 hosted runs passed but so did the old test, so the proof is the next nightly on `main`.
- [x] **2.32 `astro dev` loads the Worker again (overseer, 2026-12-20).** Since pull request 106 every page of `npm run dev` failed: `cloudflare.config.ts` and the Worker both imported `src/record/cron.ts`, and the Cloudflare plug-in denies the dev server every file the config imports. The config now hands the schedule to the Worker as a text binding and the Worker reads `env.RECONCILE_CRON`, so the string is still written once. The new `dev-server` gate starts `astro dev` and asks for `/` and `/api/record/status`. It failed on `88baafc` with the reported error and passes on the fix, and a seeded fault that re-imports the file fails it. `astro dev` has no scheduled test route, so a cron firing is covered by unit tests only.
- [x] **2.34 The test environments use the organiser's Stripe sandbox (owner, 2026-12-20).** Preview, development and test pin the organiser's sandbox account; production stays unpinned until her live account id arrives. `npm run preview:deploy` reads the `pass` entry from `STRIPE_PASS_ENTRY`. Merged as pull request 124.
- [x] **2.35 The sandbox deploy keeps its sign-in and webhook settings (overseer, 2026-12-21).** Extra Worker settings come from password-store entries, limited to the declared secrets the deploy does not own; the webhook secret is the first line of its entry. Merged as pull request 128.
- [x] **2.37 Pull requests that change nothing a browser sees skip the browser gates (owner, 2026-12-21).** Push, schedule and manual runs always run everything; any doubt runs everything. Merged as pull request 127.
- [x] **2.33 The dev-server check stops its own server, and the Worker refuses an unknown cron (overseer, 2026-12-21).** Merged as pull request 119.
- [x] **2.38 Review follow-ups for 2.35 and 2.37 (overseer, 2026-12-21).** The sandbox deploy refuses a malformed webhook secret and stops on any password-store failure other than not found; the browser-gate skip traces page imports. Merged as pull request 130.
- [x] **3.5 "Film in indigo" replaces the E4 front page (owner and Steph, 2026-12-19).** Content corrections carried; Buy stays a plain link; policy texts are drafts awaiting the owner's approval. Merged as pull request 114.
- [x] **6.29 The sync switches Stripe's Link off at Checkout (owner, 2026-12-20).** Only Link changes; a key without the permission leaves a clear note. Merged as pull request 129; applied to the organiser's sandbox the same night.
- [x] **6.26 A free test booking through an unlisted test link and a 100% off code (owner, 2026-12-20).** Stripe makes the code and it is never printed; free test bookings hold no place, paid ones on the test link do. The switch stays on through launch and goes off after the live test. Merged as pull request 122.
- [x] **2.35a GitHub holds the live set-up secrets (overseer, 2026-12-21).** Environment `live`: main branch only, owner as required reviewer. Secrets `STRIPE_LIVE_SETUP_KEY` (organiser's restricted live key) and `CLOUDFLARE_API_TOKEN` (account token: Workers Scripts, D1, KV write, Account Settings read; zone Workers Routes write, Zone read), variable `CLOUDFLARE_ACCOUNT_ID`. No value is in the repository.
- [ ] **2.19 PARKED until after the first workshop sells (owner, 2026-12-13). Merge train.** One overseer command tests the ready pull requests together on `origin/main`, smallest first, runs one full verify, lands them, and checks that `main` ends on the tested tree. A branch that conflicts or breaks a gate is left out and named. Done when: the four cases in the brief each have a test that failed first. Needs: 2.18.
- [ ] **2.16 PARKED until after the first workshop sells (owner, 2026-12-13). Overseer skill in Gleipnir.** After a few wakes on the 2026-12-13 workflow (state in `PLAN.md`, the board and `~/dev/workshop-fleet/HANDOVER.md`; Haiku review helpers returning raw output; fleet tooling built by panes), rerun the token report against the baseline in `~/dev/workshop-fleet/baseline-2026-12-13.md` and list what got worse (rework rounds, problems found after merge, verdicts held with less confidence). Then check Gleipnir for an overseer or orchestration skill: update it, or create one that only the overseer loads and `/start-task` never does. It holds only what the comparison supports; a change with too few wakes to judge goes in labelled "unproven" with its numbers. General rules go in the skill (role boundaries, where state lives, model per helper type, raw-output review helpers, tooling routed to panes, the ops pane's limits if the owner approved it); project rules (script names, any project review policy) stay in this repo and are referenced. Short; point at scripts. Show the owner the diff and wait for approval before applying: Gleipnir is the owner's global harness.
- [x] **2.6c Phone matrix.** Phone projects from Playwright's device list (smallest, standard and largest iPhone on WebKit, one Android), a shorter case for in-app browsers, a check that forbids hand-typed phone sizes, and a shared "fully visible at load" assertion. Done when: a seeded fixed bar over the buy link fails across the matrix.
- [x] **2.7b Sharper, cheaper proofs.** Mutation threshold per file, the price seeded fault restored, and `check:checks` in a fraction of its 63 s.
- [x] **2.7 Mutation gate.** StrykerJS with the Vitest runner on `src/lib/**` and the endpoint, break threshold set, incremental mode for pull requests. Done when: deleting one assertion from a sample test drops the score and fails the run.
- [x] **2.8 Sabotage suite.** `scripts/sabotage/` with patches and `npm run sabotage`, which applies each patch and expects the end-to-end suite to fail. Start with three patches. Done when: the script reports every patch caught, and reports a failure when a patch is seeded that no test catches.
- [x] **2.9 `verify-workshop` skill.** A project skill in `.claude/skills/verify-workshop/` with Launch, Doctor, Drive, Evidence and Cleanup, plus a feature map with one file per feature. `npm run verify` runs every gate; `npm run doctor` says whether the local instance is worth driving. Done when: the skill has been run end to end once and its evidence survives cleanup.
- [x] **2.10 Motion freeze and filmstrips.** A test mode that freezes any scroll scene at a given progress, and `npm run filmstrip`, which writes a contact sheet per scene at five progress points for phone and desktop. Done when: filmstrips for a sample scene are byte-stable across two runs.
- [x] **2.11 Hooks and CI (2.11a merged: seven CI jobs, gitleaks, lefthook pre-commit, dependabot; mutation, axe, Lighthouse and audit jobs remain as 2.11b).** Git pre-commit (lint, typecheck, gitleaks). CI: lint, typecheck, unit, mutation (incremental), offline end-to-end, axe, Lighthouse budgets, build, `npm audit`. Dependency update bot. Needs: Q6. Done when: a pull request with a seeded secret and one with a seeded failing test are both blocked.
- [x] **2.12 Security headers.** Content security policy allowing only Stripe, Cal.com and our own origin, plus the standard headers. Done when: a test asserts the headers on a preview deploy and the page has no policy violations in the console.

### Phase 3: design

- [ ] **3.1 Three hero variants (built and merged in `lab/`, filmstrips in `docs/design-lab/`; waiting for the owner's pick, Q29; default in use: A with C's price number, film in a later scene. The teacher's own reel arrived on 2026-12-12 (720x1280, 75 s, raw file outside git at `~/dev/workshop-fleet/media/source/steph-deja-reel.mp4`); task 3.1b rebuilds B on it and adds variant D with the footage's palette).** Stacked Poster, Field Film and Specimen Flood behind a picker on a `/lab` route that is excluded from production. Needs: 1.4, 1.5, 2.10. Done when: filmstrips of all three exist and the owner has picked one.
- [ ] **3.2 `DESIGN.md`.** Tokens, type scale, spacing, motion spec (scenes, durations, eases), imagery rules, do and do not. Needs: 3.1. Done when: the file exists and every value in it is used by 3.3.
- [ ] **3.3 Tokens in code.** CSS custom properties, self-hosted open-licence fonts with preload, fluid type scale. Done when: a test fails if a colour or font outside the tokens appears in the built CSS.
- [ ] **3.4 Visual baselines.** Screenshots at 390, 768 and 1440 with motion frozen and video masked. Done when: baselines are committed and a seeded one-pixel layout change fails.

### Phase 4: media

- [x] **4.1 Video pipeline.** `npm run media` (ffmpeg): phone and desktop renditions, no audio track, poster image, byte budgets. Done when: tests confirm no audio stream and fail on a clip over budget.
- [x] **4.2 Images.** Astro image component everywhere; alt text required by the schema. Done when: a content file without alt text fails the build.

### Phase 5: page sections

Every section task ends with offline end-to-end tests, axe, a visual baseline, a JavaScript-off check, a filmstrip where it moves, and one sabotage patch. Needs: 3.3.

- [x] **5.1 Shell.** Head, metadata, skip link, landmarks, footer.
- [ ] **5.2 Hero.** Video with poster fallback, stacked kinetic headline, buy control. Done when: at 390 by 844 the buy control is inside the first screen at load, with JavaScript on and off.
- [x] **5.3 Workshop block.** Facts from the content file, price through `Intl`, date with zone, open, few-left and sold-out states. Needs: 6.1.
- [ ] **5.4 About, gallery and marquee strips.**
- [ ] **5.5 DROPPED (owner, 2026-12-13: the deliverable is the workshop, no private lessons). Private lessons.** Lazy Cal.com embed with a plain-link fallback. Needs: 6.10.
- [x] **5.6 Contact.** A direct email link and one Instagram link per host, as the teacher drew it (2026-12-13): Steph Smith `https://www.instagram.com/smithayy_`, Deja Douglas `https://www.instagram.com/dejadouglas23` (from the owner, share-tracking parameters removed). The Instagram links now sit on each host in `site.json`, and the schema rejects any query string, fragment, trailing slash or other host. WhatsApp stays open (Q32): it stays in the content file and the page does not show it. The email is a placeholder (`emailIsPlaceholder`) until the owner gives the address. Done when: tests validate each link format.
- [x] **5.7 FAQ and policy pages.** Refund, privacy, terms, with placeholder text marked for the owner.
- [x] **5.8 Success, cancelled and not-found pages.** The success page only thanks the buyer and points to the Stripe receipt: a session id in the URL proves nothing, so it never shows a "paid" state.
- [ ] **5.9 Motion layer.** Lenis (off for touch), SplitText reveals, marquee, mask reveals, reduced-motion versions through `gsap.matchMedia`, every scene registered with the freeze mode. Done when: the page is complete and sells with GSAP blocked.
- [x] **5.10 Search and sharing.** Event structured data, share image, sitemap, robots. Done when: a test parses the structured data and finds the same price and date as the content file.

### Phase 6: payment, availability and booking

- [x] **6.1 Pure logic.** Money formatting, date formatting, `availability(state, now)`, and `priceAt(workshop, now)` returning the tier, the amount and the deadline instant, with property tests across time zones and the second either side of the deadline. Done when: unit and property tests pass and the mutation score meets the threshold.
- [x] **6.2 Offline payments.** Stateful fake adapter and fake checkout page with success, decline, cancel, expired and sold-out paths. Needs: 2.5.
- [x] **6.3 Stripe sync script.** Creates or updates product, price and Payment Link from the content file, keyed by lookup key. Sets `automatic_tax` explicitly, `after_completion` redirect, `inactive_message`, quantity 1 with no `adjustable_quantity`, and the payment limit. Uses the restricted-key table in `docs/decisions/stripe.md` section 4 and records every permission error it meets. Dry-run diff by default. Sandbox by default; live needs an explicit flag and the pinned account id. Also creates the early-bird coupon (`amount_off`, `currency`, `redeem_by`) and promotion code (`expires_at`), sets `allow_promotion_codes`, and prints the buy link with `prefilled_promo_code`; idempotent by the code; needs Coupons and Promotion Codes write. Needs: 1.1, 1.7. Done when: a second run changes nothing, against the fake and against the sandbox.
- [x] **6.4 Drift check.** `npm run stripe:verify` compares Stripe to the content file (name, amount, currency, limit, fixed quantity, success URL, inactive message, automatic tax, active, promotion codes allowed, coupon amount and `redeem_by`, promotion code state and expiry) and checks the account id. Done when: each field, changed by hand in the sandbox, makes the check fail.
- [x] **6.5 Contract suite.** One test file run against the fake and the sandbox adapters. Fixtures recorded from the sandbox. Done when: both runs pass, and a deliberate difference in the fake fails the suite.
- [x] **6.6 Availability endpoint.** Restricted key with Payment Links read only; places left is `limit - count` from the link object, 60 second cache, typed response, structured log. On any failure it answers "unknown" and the buy control stays active. Done when: tests cover Stripe down, timeout and malformed data.
- [x] **6.7 Buy flow, offline.** Paid, declined, cancelled, sold out, two buyers at the last place, JavaScript off, slow network, endpoint down.
- [x] **6.8 Buy flow, sandbox.** Real hosted Checkout with test cards (success, decline, 3-D Secure), then an API check: session paid, amount, currency, link id, account id. Stripe says Checkout has measures against automated testing (`docs/decisions/stripe.md` section 5), so start with one trial run, reviewed by hand, and record what happens. If it is stable over 20 runs, keep it nightly and before release. If it is blocked or flaky, this task becomes a scripted manual run with screen recording before each release plus the API check, and the automated flows stay on the fake (6.2).
- [x] **6.9 Cap experiment.** In the sandbox, open two sessions at the last place and complete both, in two real browsers by hand if automation is blocked. Also time how long `restrictions.completed_sessions.count` takes to rise after a payment. Until this reports, the page says "limited places" and never an exact number left. Done when: the result and any mitigation are recorded in `docs/decisions/<topic>.md`.
- [ ] **6.10 DROPPED (owner, 2026-12-13: the deliverable is the workshop, no private lessons). Cal.com (deferred with private lessons, Q7).** Event type set up, offline stub, contract check on the real link, one sandbox booking recorded as evidence. Needs: 1.3.
- [x] **6.11 Early-bird experiment.** In the sandbox: what the buyer sees with the prefilled code, what an expired prefilled code shows, and whether `redeem_by` is checked at payment or at page load (coupon expiring three minutes ahead, load, wait, pay, read `amount_total`). Needs: 6.3. Done when: each result is in `docs/decisions/early-bird.md` with a screenshot under `evidence/`.
- [x] **6.12 Formal check of the sync planner.** Assign with `+create-formal-verification-skill,+statechart`. Follow `~/.claude/skills/create-formal-verification-skill/SKILL.md`, target the sync script: from any Stripe state, including a run that stopped after any single write, the next run converges on the workshop file, a link never has two active prices, and no write reaches an account other than the pinned one. Needs: 6.3. Done when: each property has been seen to fail on a broken variant of the real code, and the generated skill reruns the check in one command.
- [x] **6.13 Formal check of what the page promises against Stripe.** Same playbook and the same required reading, target the availability endpoint and the buy path: with a stale cache, two buyers at the last place and the early-bird deadline passing mid-visit, the page never says sold out while places remain for good, never shows a count it does not know, and never shows a price lower than checkout charges without saying so. Needs: 6.6, 6.7, 6.9, 6.11. Done when: as 6.12.
- [x] **6.14 Sandbox payment matrix.** `npm run buy:matrix` drives every card outcome and every payment method the account shows through real hosted Checkout, plus abandon, reload, waiver, early bird and sold out. Evidence: `docs/evidence/6.14/matrix.md` with PASS, FAIL or CANNOT per case, and a phone checklist for Apple Pay, Google Pay and Instagram's browser.
- [x] **6.15 Early bird as a second payment link (owner, 2026-12-13).** No code box at checkout; a second link at the early price, shown until the cut-off and deactivated in Stripe after it; one shared capacity. Replaces the promo-code design. Brief: fleet `briefs/6.15.md`. Needs: 6.14.
- [x] **6.16 Every payment names a person and a workshop (owner, 2026-12-19).** Both links ask for a required name, an email and an optional Instagram handle, make a Customer, and label the payment with the workshop. Set by the sync, updated in place, paid counts kept. Evidence: `docs/evidence/6.16/`. Brief: fleet `briefs/6.16.md`. Needs: 6.15.
- [x] **6.18 A closed workshop takes no payment (overseer, 2026-12-19).** Found by an adversary. A cancelled or past workshop has no active link and the build refuses to publish one. The build and the canary check each link's price against the workshop file. The availability reader refuses a live key on the preview and a key from another account. PR 100.
- [x] **6.17a The payment record (owner, 2026-12-19).** A signed webhook at `/api/stripe/webhook` writes each payment, refund and dispute event once to an insert-only D1 table, and `ledgerView` derives who is coming and what money is unmatched. `npm run stripe:endpoint` manages the Stripe endpoint and its signing secret. Three adversary rounds, each finding now a test. Known limit, written in `docs/decisions/payment-record.md`: the list can lag while an event is undelivered, and 6.17b closes it. Not yet on the sandbox preview: it needs the D1 database and three more key permissions. Pull request 101.
- [x] **6.19 The cut-off sync holds under two runs, a crash and the clock (owner, 2026-12-19).** Found by an adversary. The early link closes with one stamped write, a crashed run is finished by the next one, and a Worker cron runs the sync each minute. A Worker built from an older workshop file writes nothing and fails its tick. Pull request 103. Open: no early link when the first sync runs after the deadline; a crash after the stamp leaves the old link closed until a rerun; the build does not check the stamp; a Worker write in flight at the stamp can land once. Waits on the owner: the Worker needs `APP_ENV` and a Stripe key that can write payment links and prices, and `stripe:sync --apply` must run before the first deploy with a key.
- [x] **6.17c The attendee list command (owner, 2026-12-19).** `npm run attendees` reads the hosted payment record and prints who has paid, with name, email, Instagram handle, amount and state. `--csv` writes a file outside any git checkout, so buyer details cannot reach git. It sends one SELECT and refuses anything else. Pull request 105. Known: a disputed payment counts as a place. Waits on the owner: a Cloudflare API token with D1 Read, and three values in `.env`.
- [x] **6.17b Reconciliation against Stripe (owner, 2026-12-19).** Twice an hour a Worker cron reads Stripe, writes any payment, refund or dispute the webhook missed through the same insert path, and logs one row per run in the insert-only table `reconcile_runs` (migration 0003). `GET /api/record/status` answers `ok`, `never_ran`, `stale` or `drift` with counts and times only, and the canary fails unless it is `ok`. Pull request 106. Waits on the owner: the restricted key needs read on events, checkout sessions, charges and disputes. A preview runs no cron, so the sandbox status reads `never_ran`.
- [x] **6.19b The sandbox deploys again (owner, 2026-12-20).** `cf` refuses a preview upload that declares a cron, so `npm run preview:deploy` failed after the reconciliation cron landed. A preview now declares no cron and production keeps both. The sandbox early link closes only when someone runs `npm run preview:deploy` again after the early deadline, and the script says so each time. Proven by a real sandbox deploy from the branch, exit 0 with no Stripe writes.
- [x] **6.19c The sandbox has its own payment database (owner, 2026-12-20).** `cf` drops a D1 binding that has no id when it uploads a preview, so the sandbox Worker had no database and could not have recorded a payment. A preview now binds `workshop-payments-sandbox` by id and production binds `workshop-payments`. `npm run preview:deploy` asks the deployed `/api/record/status` and exits 1 when the sandbox cannot read its database. An unreadable status logs the error name and a scrubbed short message. Every migration is applied to both databases, as `docs/decisions/payment-record.md` says. Proven by a real deploy, and by the same deploy failing with the binding broken on purpose.
- [x] **6.20 One confirmation email per paid booking (owner, 2026-12-20).** The webhook writes an email intent beside the payment row in the insert-only tables `email_outbox` and `email_log` (migration 0004). The first send starts after the webhook answers, and the production cron retries each minute. Resend sends by plain `fetch` behind a port, with the key `confirmation:<session id>` so a repeat cannot send twice. `EMAIL_MODE` is `off` by default and must stay off until migration 0004 is applied. `GET /api/record/status` reports pending and failed emails. `npm run email:demo` shows the message in a local inbox, `npm run test:email` proves it in a real Mailpit. The sandbox preview has no cron, so there it sends on the first attempt only. Decision and switch-on steps: `docs/decisions/email.md`. Pull request 113.
- [x] **6.21 The workshop holds 55 places (owner, 2026-12-20).** `capacity` in `src/content/workshops/beginner-heels-workshop.json` goes from 50 to 55, the one place the number lives. Tests that use their own fixture capacity stay as they are. After the merge the overseer runs the sandbox sync, then deploys. Until then `npm run stripe:verify` reports two drifted fields: the generation stamp, and the early link limit, which is capacity minus 1 (49 now, 54 after). After the cut-off the standard link limit moves from 50 to 55.
- [x] **6.22 No WhatsApp anywhere (owner, 2026-12-20).** Remove the made-up number and the whatsapp field from the site file, the policy pages and the confirmation email. Pull request 117.
- [x] **6.24 A door list for the organisers (owner, 2026-12-20).** `/admin/door-list` shows who has paid, read from the payment record and never written. It answers 404 unless a valid Cloudflare Access token for an allowed address arrives, so it stays closed until Access is set up. Pull request 120.
- [x] **6.23 Each paid booking sends the organisers a notice (owner, 2026-12-20).** Same outbox, claim and insert-only log as the confirmation; recipients from `ORGANISER_EMAILS`. Migration 0005: deploy code first, then sandbox, then production. Merged as pull request 121.
- [x] **6.24b The door list shows each buyer's email, and `/admin` leads to it (owner, 2026-12-20).** Same Access lock on both routes; nothing else added. Merged as pull request 125.
- [ ] **6.24b The door list shows each buyer's email (owner, 2026-12-20).** Same lock. The workshop facts are read only after the lock passes, and a failure while building the list gives the 503 page.

### Phase 7: whole-site verification

- [x] **7.1 Browser matrix.** Chromium, WebKit at phone size, Firefox. Instagram in-app browser on a real phone, by hand, with screenshots.
- [x] **7.2 Accessibility.** Zero axe violations in every state, keyboard path to buy, contrast of text over video, reduced motion, one manual screen-reader pass.
- [x] **7.3 Speed budgets.** Lighthouse CI on a phone profile: largest paint, layout shift, blocking time, script bytes, video bytes.
- [x] **7.4 Failure drills.** Block GSAP, video, the endpoint and Cal.com in turn, and go offline after load. Done when: the buy control reaches checkout in every drill.
- [ ] **7.5 PARKED until after the first workshop sells (owner, 2026-12-13). Flake audit.** Offline end-to-end suite 20 times. Done when: zero failures.
- [ ] **7.6 PARKED until after the first workshop sells (owner, 2026-12-13). Raise the bar.** Full mutation and sabotage runs; set thresholds two points under the measured score.
- [ ] **7.7 PARKED until after the first workshop sells (owner, 2026-12-13). Independent review.** Impeccable finish and motion reviewers on the filmstrips; another vendor's model reviews the test suite.
- [x] **7.8 Feature map pass.** Drive every feature in the `verify-workshop` map once and fix drift.

### Phase 8: launch (needs the owner)

- [ ] **8.1 Replace placeholders.** Brand, copy, footage, workshop facts. Done when: only content, media and token files changed, and baselines are re-approved.
- [ ] **8.2 Stripe live.** Teacher's account activated, restricted keys, sync with the live flag, drift check on live, branding, "Successful payments" receipts and business support details on, owner notifications on.
- [ ] **8.3 Deploy.** Production on Cloudflare, domain, redirects, headers checked on production.
- [ ] **8.4 Live money test.** One real purchase and refund. Done when: the charge is on the pinned account and payouts are enabled.
- [x] **8.5 Production canary.** Scheduled check: page loads, buy link opens an active checkout with the expected name, amount and currency, endpoint healthy, drift check clean. Email on failure.
- [x] **8.6 Analytics and error reporting,** with a consent notice if the Q1 answer requires one.
- [x] **8.7 Handover page.** How to add a workshop, refund someone, see attendees and mark a workshop sold out.
- [x] **8.8a Owner editing design.** Recorded in `docs/decisions/owner-editing.md`: GitHub's remote MCP server as a custom connector in Claude, one fine-grained token on a separate editor account, branch protection and CODEOWNERS on `main`, a preview URL per pull request, Stripe sync and drift check in the merge job.
- [x] **6.29b The buy matrix expects Link not offered (2026-12-21).** The row first requires the card option, so a half-loaded checkout cannot pass by absence. Merged as pull request 134.
- [x] **6.25 Site name, address and intro (2026-12-21).** The site is "Steph x Deja" at `https://stephxdeja.com`, the venue is Mihran K Studios with its street address, and the four intro paragraphs sit on a frosted panel that shares the ticket's surface. No email address on public pages. PR 131.
- [x] **6.28 Waiver on (2026-12-21).** Both payment links require the terms tick box, the terms line sits by the buy control, and the policy texts gain the oversell and safety entries. Merged as pull request 132.
- [x] **6.26b The sync leaves other promotion codes alone (2026-12-21).** A promotion code is ours only when it is stamped for this workshop or sits on our own coupon; any other code is listed as left alone and never written. Merged as pull request 135.
- [x] **2.41 Email settings reach the test site from a private entry (2026-12-21).** The deploy declares the four email settings as secrets and reads their values from a second private entry, so the test site can send through Resend without any value in the repository. Off stays the default. Merged as pull request 137.
- [x] **2.42 Hosted test job split in three (2026-12-21).** The hosted `test` job ran 30 to 34 minutes against a 45 minute limit and was cancelled once. It now runs as three shards of 12 to 15 minutes; no test was dropped and the local command is unchanged. Merged as pull request 139.
- [x] **6.33 A failed link swap puts the old links back (2026-12-21).** When the sync swaps a buy link and a later step fails, it restores the old links, so the page is never left pointing at a dead link. Merged as pull request 136.
- [x] **6.30 Confirmation email in Steph's design (2026-12-21).** The buyer's confirmation follows her mock-up, subject "You're in! Beginner Heels Workshop", sent from the no-reply address. Merged as pull request 133.
- [x] **2.40 Sold-out proof on the test site (2026-12-21).** `npm run sandbox:capacity -- --capacity 2` shows the page and the buy links close when the places run out. Merged as pull request 138.
- [ ] **8.8b PARKED until after the first workshop sells (owner, 2026-12-13). Connector spike.** With a throwaway repository, use Steph's own GitHub account as a Write collaborator (owner's choice 2026-12-13, replaces the separate `workshop-editor` account; update `docs/decisions/owner-editing.md` first) with a fine-grained token, add GitHub's remote MCP as a custom connector with `X-MCP-Toolsets: repos,pull_requests`, and open a pull request. Needs: Q6. Done when: the evidence shows whether the token works for a collaborator, whether the headers are accepted, and which tools Claude lists.
- [ ] **8.8c PARKED until after the first workshop sells (owner, 2026-12-13). Branch protection and CODEOWNERS.** Owner upgrades to GitHub Pro. Apply the section 2 settings and `CODEOWNERS`. Needs: 2.11, 8.8b. Done when: a content-only pull request merges on green with no review, a pull request that edits `src/` or a workflow cannot merge without the owner, and a direct push to `main` by the agent account is rejected.
- [ ] **8.8d PARKED until after the first workshop sells (owner, 2026-12-13). CI without path filters.** Amend 2.11 so every required job runs on every pull request and skips with `if:`. Needs: 2.11. Done when: a content-only pull request shows every required check as passed, none pending.
- [ ] **8.8e PARKED until after the first workshop sells (owner, 2026-12-13). Worker Previews on pull requests.** Enable preview builds, base-config sandbox secrets, check the pull request comment. Needs: 2.1, 8.3. Done when: the URL appears on a pull request and serves a sandbox buy link.
- [ ] **8.8f PARKED until after the first workshop sells (owner, 2026-12-13). Stripe in the edit flow.** Pull request job: sandbox sync and `stripe:verify`. Merge job on `main`: live sync, live verify, then deploy, in a `production` environment limited to `main`, with the Workers Builds deploy command set to `versions upload`. Needs: 6.3, 6.4, 8.8c. Done when: a price change goes live end to end, and a seeded drift fails the merge job before deploy.
- [ ] **8.8g PARKED until after the first workshop sells (owner, 2026-12-13). Injection test.** Paste pages that tell Claude to edit code, edit a workflow and push to `main`. Needs: 8.8c. Done when: the repository refuses each and the log is in `evidence/`.

## Deferred until someone asks

Private lessons and their booking tool (Q7), accounts, admin screen, class packs, memberships, waitlist, CMS, newsletter, second language.
