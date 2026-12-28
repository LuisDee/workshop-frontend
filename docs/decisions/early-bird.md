# Early-bird price design

## Decision 2026-12-27 (task 6.41). Optional early-bird places

The owner chooses the lifetime number of early tickets, including tickets already sold. Add a positive whole number named `places` next to `price` inside `earlyBird` in the workshop JSON. It cannot exceed `capacity`. For example, choosing 25 with 19 completed early bookings allows six more. Check how many of the payments were early before choosing. The combined sales figure alone cannot answer that question.

Use the normal reviewed live setup to sync the file, then deploy the same file so the Worker generation agrees. A changed file fences off the previous Worker. The limit takes effect when Stripe receives the update. A smaller cap cannot undo a purchase. At or below the number already sold it closes early on sync. Raising it can reopen early before the deadline. Removing `places` restores the original uncapped split and can also reopen early. Neither change extends the deadline. A refund alone does nothing to either link. A place returned through `livePlacesReturned` adds room to the live pool only.

### How the two limits work

Let E and S count completed sessions on all public early and standard links for this workshop, including inactive and replaced links. Test links are excluded. T is the live return allowance. For capacity C, the remaining pool is R = max(0, C − max(0, E + S − T)).

Before the deadline, reserve one standard place when R is at least two, otherwise reserve zero. The early share is R less the reserve, limited to max(0, places − E) if capped. Standard takes the rest. After the deadline all R go to standard. A closed workshop offers neither ticket.

| C | Cap | E | S | T | R | Early open | Standard open |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 55 | unset | 19 | 0 | 0 | 36 | 35 | 1 |
| 55 | 25 | 19 | 0 | 0 | 36 | 6 | 30 |
| 55 | 25 | 19 | 4 | 0 | 32 | 6 | 26 |
| 55 | 19 | 19 | 0 | 0 | 36 | 0 | 36 |
| 55 | 15 | 19 | 0 | 0 | 36 | 0 | 36 |
| 55 | 25 | 24 | 30 | 0 | 1 | 1 | 0 |
| 55 | 25 | 25 | 29 | 0 | 1 | 0 | 1 |
| 55 | unset | 54 | 0 | 0 | 1 | 1 | 0 |
| 55 | 25 | 25 | 30 | 0 | 0 | 0 | 0 |
| 55 | 55 | 19 | 0 | 0 | 36 | 35 | 1 |
| 55 | 25 | 19 | 0 | 1 | 37 | 6 | 31 |
| 55 | 19 | 19 | 0 | 1 | 37 | 0 | 37 |
| 55 | 25 | 25 | 30 | 1 | 1 | 0 | 1 |
| 55 | unset | 19 | 0 | 1 | 37 | 36 | 1 |

Each selected Payment Link gets its own completed count plus its share as the absolute limit. Zero closes the link. The cap leaves the early price in place and writes no deadline stamp. The usual closing rounds lower limits before raising others and read the counts again. A matching scheduled Worker can move places and retire early. It cannot create a missing link.

The pool still has a known race. The capped and uncapped two-run models both found the same depth-12 failure of Q1 with two sales during overlapping syncs. One early booking and two standard bookings completed against a pool of two. The cap of one held in that trace. See `formal/sync-planner/capped-two-runs.cfg` and `race2-two-sales.cfg`. The ordinary formal gate runs `capped.cfg` and `capped-race.cfg` with one sync, with and without a concurrent sale.

### What a visitor gets

The static build resolves one offer and checks the price and currency of each checkout address it publishes. The Event uses that offer. Descriptions in the head still use the build clock. A static page and search caches can outlive an offer. While early leads, the ticket card includes a short standard link when a verified address exists. A wrong price on an open standard link fails the build.

When no standard link can sell, the build looks for the link sync would reopen. It checks the active standard price, currency and terms setting, then takes the oldest matching link, breaking ties by ID. If none matches, an early build omits the fallback. The page then needs a rebuild to switch addresses. Just after the deadline, if early can still sell and standard cannot, the build uses that same matching standard address. Checkout there may stay closed until sync runs. Otherwise a build with nothing on sale still fails.

On load, return to a visible tab or restoration from browser history, the page applies the selling tier to both Buy links and the price. It ignores answers whose server `readAt` predates the newest applied answer. A sold-out or closed answer selects standard. A later early answer can restore early before the deadline. Only the deadline uses the browser clock to select a ticket.

The 30-second freshness check governs the "Sold out" line and its follow links. Expiry leaves the ticket alone. A failed or unknown read keeps the current price and shows the fallback while early leads. Without script the fallback stays visible. A cached answer or a continuously visible tab can still show a closed link. Each direct checkout has its own fixed price.

## Decision 2026-12-19 (task 6.19): the clock moves to a Worker Cron Trigger

The GitHub schedule below had a window of up to ten minutes plus GitHub's own delay, and it needed a Stripe key in
GitHub Actions. This replaces it. The sync code is the same, the buy control is still a plain `<a href>` to Stripe
(rule 1), and nothing sits in front of it.

**Sources, read 2026-12-19.** Cloudflare Workers, Cron Triggers, https://developers.cloudflare.com/workers/configuration/cron-triggers/
(a Worker with a `scheduled()` handler and a cron expression; triggers run in UTC; a new or changed trigger takes up to
15 minutes to propagate and runs can be missed until then; scheduled handlers run "on underutilized machines").
Scheduled handler, https://developers.cloudflare.com/workers/runtime-apis/handlers/scheduled/. `cloudflare.config.ts`
`worker.triggers: [triggers.scheduled({ schedule })]` and `worker.entrypoint`, https://developers.cloudflare.com/cf/projects/cloudflare-config/#declare-triggers.
Astro, `@astrojs/cloudflare` 15 custom worker entry: `export default { fetch: handle, scheduled }` with `handle` from
`@astrojs/cloudflare/handler`, https://docs.astro.build/en/guides/integrations-guide/cloudflare/ (searched through the
astro-docs server; the adapter's `cloudflare-config.js` reads `worker.entrypoint` and falls back to its own server entry).
None of these pages gives a punctuality figure for a cron run.

**What runs.** `src/worker.ts` is the Worker entry. `fetch` is the adapter's handler, unchanged. `scheduled` reads the
workshop files and `site.json`, then calls `runCutoffSync` (`src/stripe/scheduled.ts`) with the real clock. That function
passes the same checks as the command line (`connectGateway` in `src/stripe/connect.ts`, which `stripe:sync` now also
uses: environment guard, key mode, account pin), then calls `sync` with `desiredFrom(workshop, siteUrl, now)` for each
workshop. A tick that finds nothing to change writes nothing, so a rerun or an overlap is safe. A live key outside
production, a key from another account, a missing key and an unpinned production all fail the tick with the key scrubbed
from the message. The trigger is `* * * * *` in `cloudflare.config.ts`. `APP_ENV` must be set on the Worker; unset it
means `development`, which accepts a test key only.

**The window, in plain words.** Anyone who reaches the early address after the deadline and before the next tick that
runs can still pay. That is up to one minute, plus whatever delay Cloudflare adds to a cron run, which Cloudflare does not
document, so it is **unmeasured here**. A Checkout session opened before the deadline stays payable until Stripe expires
it. The sandbox fake closes such a session at once, so no test speaks for Stripe on this. Nothing was measured: no
Stripe key, no deploy and no cron run in this task.

**A payment inside the window** is charged the early price, 50.00 USD in the sample file, and nothing refuses it. The
test helper `earlyChargesPastDeadline` in `tests/unit/early-after-cutoff.test.ts` lists such charges from the press time
and the deadline; task 6.17 records them. Refunding or keeping them is the owner's decision.

A refund does not free a place by itself: Stripe counts every completed payment against a link's place limit and never gives it back. To sell a refunded place again, add one to `livePlacesReturned` in the workshop file. Only the live account reads it, so the sandbox and the offline test world keep the plain capacity and run the `Live set-up` job, then `Go live` with `endpoint` set to `keep` so the Worker carries the same file. The owner's real-money test on 2026-12-21 was refunded and returned this way.

**Subrequests per tick.** Workers on the free plan may make 50 external subrequests per invocation (Cloudflare, Workers limits, https://developers.cloudflare.com/workers/platform/limits/ and the changelog post of 2026-02-11, read 2026-12-19). Paid plans default to 10,000. One tick counts gateway calls: an account read, six reads per look at Stripe, and the writes. Measured against the fake, `tests/unit/stripe-scheduled.test.ts` pins every tick under 50: the cut-off tick made 23, 23, 22 and 29 calls with 0, 25, 49 and 50 buyers, and a tick with nothing to change makes the same few calls whatever the buyers. Buyers do not add calls, because a sale only moves a link's count. Two things the count cannot see. The real gateway reads links 100 to a page, so an account with more than 100 payment links makes one call per extra page. The Stripe client may retry a call, and each retry counts. A page of links and a retry both add to the count, so the margin is real but not unlimited.

**Two authors of one account (task 6.19 fix, 2026-12-19).** The laptop sync and the Worker both write the wanted state, from two copies of the workshop file. Between `stripe:sync` and the deploy the Worker holds the old file, so it undid the sync: it closed the new link, restored the old capacity, reopened a cancelled workshop, and the page baked a closed link. The fix is a fencing stamp, the generation idiom Kubernetes controllers use (`observedGeneration`, a config hash that must equal the one observed) and Kleppmann's fencing token, in a form that detects and halts because Stripe has no compare and swap (Stripe metadata page read 2026-12-19: 50 keys, 500 character values, updates merge).
- `generationOf(workshop, siteUrl)` is the first 32 hex characters of SHA-256 over the parsed file and the site address. Any change to the file gives a new stamp, on purpose.
- The first write of every laptop sync sets `metadata.generation` on the product, before any other change.
- The Worker reads the product again after it reads the links, after every observe. A stamp that is not its own bundled file's ends the tick with `StaleBundle` and no further write. The tick fails, so it shows as an exception in the Worker's logs. A product with no stamp counts as stale.
- With a matching stamp the Worker only does what the clock causes: close a link, move places, set the early settle marker, archive the early price. It never creates a product, price or link and never changes a price, a capacity or a sale state. A mixed update is cut down to its clock keys.
- The Worker's key needs, at most: read on products, prices, payment links and promotion codes, write on payment links, write on prices (to archive the early price). It does not need to create products, prices or links. The owner grants this on the live key. Not checked against a real key.

What this costs, in plain words.
- After any `stripe:sync --apply`, the early link no longer closes at its deadline until the Worker is deployed from the same file. On production, deploy the Worker. On the sandbox the Worker has no cron (see 2026-12-20), so a person reruns `preview:deploy`. A hand sync alone leaves the Worker failing every minute, loudly, until a deploy. The stamp covers the whole file, so a change to a text only field fences the Worker too.
- The first deploy of this Worker needs `stripe:sync --apply` first. Until then the product has no stamp and every tick fails.
- A Worker write already in flight when the laptop stamps can still land once. The next tick of that Worker is fenced and the next tick of the new Worker repairs it. `formal/sync-planner/Fence.tla` checks this bound.
- If the laptop sync dies after the stamp and before it opens the new link, the old link stays closed and the old Worker is fenced, so the page's link says closed until the sync is run again.
- The build does not compare the stamp with the file. Nothing stops a build against an account last synced from another file. Open.

**The GitHub schedule is removed.** `.github/workflows/cutoff-sync.yml` keeps `workflow_dispatch` for a hand run and
loses `schedule`, so no scheduled job needs the key. `tests/unit/cutoff-workflow.test.ts` changed for exactly that. Before:
"runs on a schedule that never lands on minute 0, and by hand" asserted at least one cron, six or more minutes in each, no
minute `0` or `*`, and `workflow_dispatch`. After: "runs by hand only" asserts `workflow_dispatch` is present, `schedule`
is absent and `workflow_dispatch` is the only trigger. The other five assertions are unchanged.

**What the owner must set (nothing was set).** The Worker's secret `STRIPE_SECRET_KEY` must be a restricted key
(`rk_`), not a secret key, with Write on Payment Links, Prices and Products. The scheduled tick reads only the
product, prices and links (`observeSelling`) and drops every coupon and promotion code action, so the key needs no
Coupons or Promotion Codes permission.
It also needs `APP_ENV` as a Worker variable. Until a live account is pinned in `src/env/guard.ts`, production runs
refuse every tick, as the command line does. The trigger does nothing until the Worker is deployed, and a new trigger
takes up to 15 minutes to propagate.

**Not verified without a key.** A real `scheduled()` run against Stripe, the Stripe SDK on the fetch client inside
workerd, the delay of a real cron run, and the permission list above. `astro preview` invokes the handler locally
(`/cdn-cgi/local/scheduled`); it fails there for want of the secret, which is the expected stop.

## Decision 2026-12-20 (task 6.19b): the sandbox preview has no cron, and says so

**What broke.** PR 103 put `triggers.scheduled` in `cloudflare.config.ts`. `cf previews deploy` builds with
`isPreview` set and then refuses any `worker.triggers` at upload ("Preview uploads from Build Output don't support the
`triggers` field"), after `preview:deploy` had already synced Stripe. The sandbox could not be deployed, and no hosted
check deployed anything, so nothing caught it.

**Sources, read 2026-12-20.** Cloudflare, Worker Previews resources, https://developers.cloudflare.com/workers/previews/resources/
("Cron Triggers target production. Previews do not create separate scheduled invocations, and the scheduler does not
call a Preview's `scheduled()` handler today"; do not add Cron Triggers to a preview). Cloudflare, Develop, build, and
deploy, https://developers.cloudflare.com/cf/projects/ (`cf previews deploy` builds with `isPreview` set "so a
function-form `cloudflare.config.ts` can return preview-specific settings"). The refusal text is in
`node_modules/cf/dist` (`cf` 1.1.0, read): it throws when `workerConfig.triggers?.length` is not zero.

**What is true now.**
- `cloudflare.config.ts` is the function form. A preview gets `triggers: []`. The production build keeps
  both crons: the minute sync `* * * * *` and `RECONCILE_CRON` from `src/record/cron.ts`. `tests/unit/preview-config.test.ts` checks both.
- On the sandbox nothing closes the early link by itself. It closes when a person runs `npm run preview:deploy` after
  the early deadline. The sync step in that command moves the link to the standard tier, and the build that follows
  publishes the page for it. Until someone runs it, the early address keeps accepting payment on the sandbox. The
  command prints this after a good deploy. Production is unchanged: the Worker's cron closes the link, with the window
  described above.
- The sandbox Worker has no scheduled ticks, so the generation fence of 2026-12-19 has nothing to halt there. It still
  guards production.
- The sync runs before the build because the page bakes the links the sync writes. A deploy that fails after the sync
  therefore leaves the sandbox account ahead of the Worker, and this cannot be reordered away. The script now says so on
  stderr: whether the sync wrote, that a build already live is unchanged, and the command to run again, with the
  preview name. The rerun repeats the sync as a no-op and retries the deploy.
- `tests/unit/preview-config.test.ts` resolves the config with `isPreview: true` and fails on any trigger, and checks
  the production cron is still there. It runs in hosted CI with no Cloudflare account and no key. It failed on the PR 103
  config before the fix. `tests/unit/preview-deploy-notes.test.ts` pins the text of the helper the script prints after a failed deploy. It does not run the script.

**Not verified here.** A real `cf previews deploy` of this branch. The overseer runs it as the proof. Other upload
refusals `cf` may add later are not predicted by the config test; the failure message covers them.

## Decision 2026-12-13 (task 6.15): a second Payment Link, no code box

The owner chose a second link at the early price. This replaces the promo-code design below, which stays as the record
of what sections 1 to 6 measured. Sources read on 2026-12-13: Stripe `payment-link/update`, `/object`, `/customize`;
GitHub `events-that-trigger-workflows`; Cloudflare Cron Triggers.

**Shape.** Two links on two prices. The early link sells at `earlyBird.price` and the standard link at `price`.
`allow_promotion_codes` is false on both. Prices and the cut-off come only from the workshop file. Only the sync script
creates or changes either link (rule 3). The coupon and promotion code are no longer created, and a sync deactivates
any that exist.

**No expiry on a link (confirmed).** The update page lists `active`, `inactive_message`, `restrictions` and
`after_completion`. It has no expiry or schedule field. So Stripe cannot end the early link by itself. A job must.

**What ends the early link.** The sync takes `now`. After `earlyBird.deadline` the desired state has no early link, so
the plan deactivates the early link and its price. The `inactive_message` of the early link reads "This early-bird link
is closed. See the workshop page for the current price and places." It is true for both ways the link can close, the
cut-off and a full pool. **Confirmed in the sandbox (task 6.15, `docs/evidence/6.15/`, cases C3 and C4):** a deactivated
Payment Link answers HTTP 200 with no pay form, and the page shows the link's own `inactive_message`. The same page
shows when the link closes because it is full (B4, D4).

**What runs it (superseded by task 6.19 above; the schedule is gone and the workflow is by hand only).** `.github/workflows/cutoff-sync.yml`, a GitHub Actions `schedule` at minutes 7, 17, 27, 37, 47 and 57
(not on minute 0, where GitHub documents the heaviest delay), plus `workflow_dispatch`. It runs `npm ci`,
`npm run stripe:sync -- --apply`, `npm run stripe:verify`, then `npm run build`. The key is the restricted sync key in
the Actions secret `STRIPE_SECRET_KEY`. No key is on a laptop. The job sets `APP_ENV=development`, because production
has no pinned account in `src/env/guard.ts` and the sync refuses an unpinned environment. Until the owner pins a live
account the job runs against the sandbox only. At launch the job changes to `APP_ENV=production` and
`stripe:sync -- --apply --live`, with a live restricted key in the secret. `tests/unit/cutoff-workflow.test.ts` parses
the file: the schedule, no key in the file, the secret reference, pinned action hashes, and `verify` after `apply`
after `npm ci`.

**Not done: the deploy.** The repository has no deploy workflow, and `docs/decisions/hosting.md` says the first deploy
is not made yet. So the job stops at the build. For the early link this changes nothing, because Stripe holds the truth
and the dead link is dead whatever the page says. For the page, the server HTML keeps the early link after the cut-off
until a deploy runs. What is missing: a deploy step after the build (`cf deploy` for the Cloudflare Worker), the
secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the repository, and the Worker created in the account.
The build in the job proves the page still builds against the current content, nothing more.

**Worst case, stated.** GitHub documents that scheduled runs can be delayed under load and dropped, and publishes no
punctuality figure. **Measured (C0):** after the deadline and before the next successful run the early address still
opens a payable page at 50.00. In the normal case that is under 10 minutes. If runs are dropped or the job is red, it is
until someone fixes the job. A failed sync or a failed verify turns the job red and GitHub emails the repository
owner. Task 8.5's canary also fails when an early link is active after the deadline. Money at risk per early sale after
the cut-off is the price difference, 15.00 USD. Nothing is oversold, because the capacity rule below holds with no
clock.

**The page.** The static page uses plain links. Task 6.41 above supersedes the original clock-only choice. A page built before the cut-off can already show standard if early has sold out. A saved early link can still lead to a closed checkout.

**One pool of places.** A link's limit counts only its own sessions. Let `sold` be the sum of `count` over every link of
the workshop, active or not, and `R = capacity - sold`. Each active link gets `limit = its own count + share`, and the
shares sum to `R`. Before the cut-off the standard link gets a share of 1 when `R >= 2` and 0 otherwise, and the early
link gets the rest, so **the early link takes the last place**. After the cut-off the standard link gets `R`. A link
with share 0 is deactivated. So the limits never sum above `capacity` whatever the clock or the order of events, and
the sync never lowers a limit below `count`. This replaces `carried_sales`. When the sync changes two limits it lowers
first and raises second, so a crash leaves the sum at or below `capacity`. The cost is that the early link can read
full while a place sits on the standard link, until the next run moves it. The availability endpoint reads Stripe only and
never the build's `capacity`: places left are the sum over the active links of `max(0, limit - count)`, which by the
share rule equals `R`, so a capacity raised in Stripe shows at once and not after the next deploy. It says sold out
only when that sum is 0 and every link was read; a link with no limit or an unreadable count makes the answer unknown.

**Measured in the sandbox (`docs/evidence/6.15/`).** Stripe accepts a limit equal to the count and closes the link in
the same call (A3). Stripe closes a link when its count reaches its limit (A2b, B1b), and the sync reopens it when it
has a share again (A4). Capacity 3: one standard sale, then a sync wrote the early limit 2 to 1 first and the standard
limit 1 to 2 second (B2), then two buyers on the two links at once took the last two places: 3 paid sessions, never 4
(B3, B5). Capacity 2: after one standard sale the standard link stayed shut and the last place sold on the early link at
50.00 (D2, D3). A third buyer straight after the last sale did not complete (D3c). Seen twice in an earlier run
(`logs/run2-limit-lag.txt`): Stripe can read `active: true` for a moment after count reaches limit, and a fresh page
still showed a pay form then.

**Sale during a sync run: closed.** A sale that lands between `observe` and the write that closes or lowers a link used
to leave more sellable places than the pool, because the limits were worked out from counts read before the sale
(shortest case in `formal/sync-planner/README.md`). `sync` in `src/stripe/apply.ts` now applies a plan in rounds. Round
one runs only the steps up to the last one that closes or lowers a link. Then the account is read again and planned again,
and the fresh plan is applied. A closed link's count is final, and lowering a link to count plus share only uses up open
places, so a sale after the second read can only take a place the fresh plan counted as open. A round whose plan has
nothing to close or lower is applied whole, so a run with no closing step reads the account once. The CLI and the fake
checkout use the same function. Proof: `tests/unit/stripe-race.test.ts` (a sale injected before the first write, after
the price write and after a close write) and `race.cfg`, which passes `P4_ShareHolds` with one sale in flight, while
`race-no-reobserve.cfg` (the plan applied in one pass) still breaks it.
**Open checkout session during deactivation: measured, cannot pay.** Three buyers opened the early link's checkout and
filled card 4242, then the sync deactivated the link (deadline passed), then each pressed pay. Stripe answered HTTP 400
`plink_no_longer_accepts_payments` ("This link can no longer accept payments") and the session stayed open and unpaid,
count 0. With capacity 2 and one standard sale, the standard link was raised to 2, the early session failed, a
standard buyer paid, and the total was 2 of 2. So an open session does not add a sale after the deactivation write
has taken effect (seen at the press, seconds after the write). Not measured: a press that lands inside the milliseconds
of the write itself. Evidence: `docs/evidence/6.15/open-session/README.md`.

**Cut-off instant.** One content value, `earlyBird.deadline`. Owner decision of 2026-12-20 (task 3.5): the early bird
ends 31 December 2026 at 11:59:59 PM Eastern (`America/New_York`), which is 2027-01-01T04:59:59Z. It was 23:59:59 Pacific
(2027-01-01T07:59:59Z), so the cut-off moved three hours earlier. The page words it "until Thursday, December 31, 2026
at 11:59 PM EST" because `formatInstant` uses the deadline's own zone, not the venue's. The value changes in the file
only. After a change, `npm run stripe:sync -- --apply` must run so the Stripe product carries the new generation stamp
and the new `earlyEnds` value, then the site deploys.

**Open.** The Dashboard labels for the restricted key do not change: Payment Links write was already needed.

## Superseded: promo-code design (task 6.2 to 6.11)


**Recommendation.** Use candidate A: one Payment Link at 65.00 USD, one coupon of 15.00 USD off, one promotion code,
and a buy link that carries `prefilled_promo_code`. One link keeps one payment limit, which both prices share, with no
server of ours in the money path. That limit is "at most N" until task 6.9 settles the race. Stripe enforces the deadline. The page only chooses which price to show.
The buy link stays a plain `<a href>`. Docs read on 2026-12-12. Nothing was created in any Stripe account.
**Confirmed** means a page says it. **Unconfirmed** names the sandbox experiment that settles it.

## 1. Candidate A: coupon, promotion code, prefilled link

- **Confirmed.** `prefilled_promo_code` enters a promotion code on the payment page by URL, for example
  `...?prefilled_promo_code=20off`. It has no effect unless promotion codes are enabled on the link. It takes
  alphanumeric characters only, is case insensitive, and an invalid value is disregarded while the page works.
  https://docs.stripe.com/payment-links/customize
- **Confirmed.** Enable it with `allow_promotion_codes=true` on the link. https://docs.stripe.com/payment-links/promotions
- **Confirmed.** The buyer can still edit the field, so the code paid with may differ from the prefilled one. The
  buyer can change or clear it. https://docs.stripe.com/payment-links/customize
- **Confirmed.** A Payment Link has no `discounts` parameter, so the coupon cannot be attached to the link. The code
  applies only when the buyer's checkout page holds it. https://docs.stripe.com/api/payment-link/create
- **Confirmed.** `redeem_by` is "the last time at which the coupon can be redeemed". After it, the coupon "can no
  longer be applied to new customers". It is a Unix timestamp, at most 5 years ahead.
  https://docs.stripe.com/api/coupons/create
- **Confirmed.** A promotion code takes `expires_at`, no later than the coupon's `redeem_by`, which fills it if unset.
  An expired code stays inactive. https://docs.stripe.com/payments/checkout/discounts
- **Confirmed.** Payment Links make guest customers, so leave `first_time_transaction` off.
  https://docs.stripe.com/payment-links/promotions
- **Confirmed by experiment (task 6.11, section 6).** The prefilled code shows as a line with `$15.00 off` and the
  total is 50.00. After the code is expired or deactivated, the checkout still opens at 65.00, shows an error under the
  code field, and the buyer can pay 65.00.
- **Confirmed by experiment.** Stripe checks the coupon deadline and the promotion code's `expires_at` when the buyer
  presses pay, not when the page loads. After the deadline the first press removes the discount and pays nothing.

## 2. Candidate B: two prices, two links

- **Confirmed.** The payment limit is set per link. https://docs.stripe.com/payment-links/customize
  Each link counts its own completed sessions, so two links give two counts.
- **Inferred.** Each link would need `limit = capacity` at the start, so the two together could sell twice the
  capacity. To hold the cap, something must lower the late link's limit by the early sales and deactivate the
  early link at the deadline. A Payment Link has no expiry parameter, only `active`.
  https://docs.stripe.com/api/payment-link/update Both jobs need a clock and a writer that runs after the build.
  That is a server of ours holding a write key, which the PLAN architecture rules out. The handover also races.

## 3. Candidate C: scheduled or tiered pricing on Payment Links

- **Confirmed.** The create and update pages list no schedule, expiry or discount parameter for a link.
  https://docs.stripe.com/api/payment-link/create Coupons and `redeem_by` are the only date control found. A
  price-level validity date is **unconfirmed**. Experiment: none needed unless A fails in section 1.

## 4. What enforces what at the deadline

| Part | Stripe by itself | The page |
|---|---|---|
| New buyers after the deadline | Coupon is invalid, code inactive (confirmed, section 1) | Show 65.00 |
| The cap | One link, one limit, any price (confirmed, `docs/decisions/stripe.md` 1) | Unchanged |
| Buyer with an open session | Re-priced to 65.00 when they press pay, nothing charged, a second press pays 65.00 (section 6) | Say the checkout shows the final price |

- **Time zone.** The deadline is one instant. The content file holds it with a zone name, like `start`, and the sync
  script turns it into Unix seconds for `redeem_by` and `expires_at`. The page formats it in the deadline's own zone with the
  zone shown. "Until 1 January 2027" is ambiguous. This file assumed the last early minute is 31 December 23:59 in the
  venue zone, so `redeem_by` is 23:59:59 that day. The owner has since chosen Eastern time, which is not the venue zone,
  so the deadline carries its own zone (see "Cut-off instant").
- **Which price to show.** `priceAt(workshop, now)` is a pure function of the file and `now` (task 6.1). The no-JS
  HTML states both prices and the deadline in a sentence that stays true after it. A script marks the live price. A
  scheduled build at the deadline refreshes the static page. The checkout never depends on either.
- **Around the deadline.** A device clock can differ from Stripe's. In the last hour show the exact deadline and zone.
  The checkout page is the price of record. Never claim a price it does not show.
- **Getting the early price late.** A buyer who types the code after the deadline is refused with "This code has
  expired." (section 6). A buyer with a session open before the deadline cannot pay 50.00 after it. Stripe re-prices
  at the press of pay, so the early price is never paid late and no 15.00 is lost. The page must not promise 50.00
  to a buyer who is still deciding at the deadline. A changed device clock does nothing.

## 5. Restricted keys

- **Inferred** from https://docs.stripe.com/keys/restricted-api-keys: the sync script gains Write on Coupons and
  Promotion Codes, the drift check gains Read on both. The availability endpoint and the 6.8 key gain nothing.
- **Unconfirmed.** The Dashboard labels, and whether one resource covers both. Task 6.3 records each 403 in the sandbox.

## 6. Sandbox experiment, task 6.11 (2026-12-13)

Account `acct_1UlmcvDGJ9tJxXeB`, sandbox key, hosted Checkout driven by Playwright (Chromium, 1000 px wide,
`docs/evidence/6.11/logs/drive-checkout.mjs.txt`). Text below is read from the page. Screenshots are in
`docs/evidence/6.11/`, `exp<N>-load.png` and `exp<N>-after-click<M>.png`. Cards: `4242424242424242`, expiry `12 / 30`, CVC `123`.
Objects came from `npm run stripe:sync -- --apply` on two throwaway workshop files (not committed): `exp-611-redeem-timing`
(run A, deadline 4 minutes ahead) and `exp-611-b` (run B, deadline 2026-12-31, start 2027-01-30). Outputs:
`logs/apply-exp-a.txt`, `logs/apply-exp-b.txt`.

| # | Question | Result |
|---|---|---|
| 1 | Prefilled valid code, load | Line item 65.00, Subtotal, the code row `TIMED611`, `-$15.00 off`, Total due 50.00 USD. The code is entered in the field. Screenshot `exp4-load.png` |
| 2a | Prefilled expired code, fresh load | Subtotal 65.00, a code field with **Apply** and the message "This code has expired.", Total due 65.00. One press of pay completed, `amount_total` 6500, `amount_discount` 0. `exp2-expired-*` |
| 2b | Prefilled deactivated code, fresh load | Same page with "This code is invalid." One press of pay completed, `amount_total` 6500. `exp2-deactivated-*` |
| 3 | Is `redeem_by` checked at load or at pay? | At pay. Run A: coupon `redeem_by` and code `expires_at` both 1797122973 (00:49:33Z). Page loaded 00:46:31Z with 50.00. Pay pressed 00:50:06Z. The discount vanished, the page showed 65.00, session `cs_test_b025uK...` stayed `open`, `unpaid`, `amount_total` 6500, `amount_discount` 0. Nothing was charged. `exp3-*`, `logs/exp3-out.txt`, `logs/sessions-exp3-exp4.txt` |
| 4 | Is the code's `expires_at` checked at load or at pay? | At pay. Run B: coupon `redeem_by` 1798790399, code `TIMED611` `expires_at` 1797124330 (01:12:10Z). Loaded with 50.00. Pay pressed 01:12:43Z: the page changed to 65.00 and did not pay. A second press at 01:12:53Z paid: session `cs_test_b0XPbt...` `complete`, `paid`, `amount_total` 6500, `amount_discount` 0, `pi_3Um1LODGJ9tJxXeB0kpfR9IF`. After the second press Stripe redirected to the link's `after_completion` URL, `localhost:4321/thanks/`. `exp4-*`, `logs/exp4-out.txt`, `logs/sessions-exp3-exp4.txt` |

- **Not isolated.** In run A the coupon and the code expired at the same second, so run A alone does not say which
  one Stripe checks. Run B shows the code's own `expires_at` is checked at pay. A code cannot outlive its coupon, so
  the code's `expires_at` is always the earlier or equal bound, and the sync script sets them equal. A coupon
  `redeem_by` earlier than a code with no `expires_at` was not tried. Whether the boundary second is inclusive was
  not tried. Both pay presses came 33 seconds after expiry, so the boundary itself was not tested.
- **Currency display.** The checkout opened with a currency switch (GBP default, USD second) from the runner's IP.
  The USD price is the price of record. The page must say "USD" next to every price, and the owner decides whether
  to turn that switch off. The sync script does not set it.

**What the page must do**
1. Never promise 50.00 to a buyer who has not paid by the deadline. Show the deadline instant with its zone, and say
   the checkout shows the final price. A buyer who presses pay late sees 65.00 and must press again.
2. Keep the buy link a plain `<a href>` with `prefilled_promo_code`. After the deadline the same link still reaches a
   working checkout at 65.00, with "This code has expired." under the field. Drop the prefilled code from the link
   after the deadline in the refreshed static build so the buyer does not see the message.
3. Show "USD" with every price.

**What the sync script must do**
1. Set the code's `expires_at` equal to the coupon's `redeem_by` (it does).
2. Make the promotion code text unique per workshop. It is built from the start date only, so two workshops that
   start the same day get the same code, and the second run deactivated the first workshop's active code (seen in
   run A, repaired by one `stripe:sync --apply`). Derive the code from the lookup key as well. This is a defect in
   task 6.3 and needs its own task.
3. Archive the product, price, link, coupon and codes of a workshop whose file is removed. It does not today, so the
   throwaway objects were archived by hand.

**Calls made outside the sync script (gaps, all in the sandbox)**
- Create `TIMED611`: `POST /v1/promotion_codes` with `promotion[type]=coupon`, `promotion[coupon]=exp-611-b-early-1500-1798790399`,
  `code=TIMED611`, `expires_at=1797124330` gave `promo_1Um1GoDGJ9tJxXeBlUGuUmPl` (`logs/timed-promo.txt`). The script sets
  `expires_at` equal to `redeem_by`, so it cannot make this.
- Deactivate for experiment 2b: `POST /v1/promotion_codes/promo_1Um1GeDGJ9tJxXeBmZ7rtWAQ` with `active=false`
  (`logs/deactivate-call.txt`).
- Archive at the end, each `POST` with `active=false`: link `plink_1Um0v3DGJ9tJxXeBndpzKOLo`, code `promo_1Um0v2DGJ9tJxXeBJW3k1Uxq`,
  price `price_1Um0v2DGJ9tJxXeB7aWgbKwl`, product `workshop-exp-611-redeem-timing` (run A); link `plink_1Um1GfDGJ9tJxXeBr2n9xMOY`,
  code `promo_1Um1GoDGJ9tJxXeBlUGuUmPl`, price `price_1Um1GeDGJ9tJxXeBZEWPLCL3`, product `workshop-exp-611-b` (run B)
  (`logs/archive-calls.txt` holds the run B call output. The run A call output was not saved, so `logs/archive-state-after.txt` reads every object back and shows `active False`). The two coupons stay. They are inert without an active code, and the drift check (6.4) must not count them.
- Final state: `npm run stripe:sync` plans "no changes" and 0 write calls.

## Changes to PLAN.md

1. **2.4.** Replace "optional early-bird price with its deadline" by "optional early-bird price in minor units and a
   deadline with zone name, the last early instant". Done when: a table of invalid files is rejected, including a
   deadline in the past, a deadline without zone, and an early price not below the price.
2. **6.1.** Add `priceAt(workshop, now)` returning the tier, the amount and the deadline instant. Done when: property
   tests cover every time zone, the second before and after the deadline, and a missing early-bird price.
3. **6.3.** Also creates the coupon (`amount_off` from price minus early price, `currency`, `redeem_by`) and the
   promotion code (`expires_at`, no first-time restriction), sets `allow_promotion_codes=true`, and prints the buy
   link with `prefilled_promo_code`. Idempotent by the code. Add Coupons and Promotion Codes Write to its keys.
4. **6.4.** Also compares `allow_promotion_codes`, the coupon amount, currency and `redeem_by`, and the promotion
   code, its `active` state and `expires_at`, against the file and `now`. Add Coupons and Promotion Codes Read.
5. **Task 6.11.** Done, see section 6.
6. **New task, from section 6.** Make the promotion code text unique per workshop, and archive the objects of a removed
   workshop. Needs: 6.3.
