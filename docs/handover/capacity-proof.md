# Capacity proof

This page explains how to show that the last place sells and the next buyer cannot buy. The real workshop has 55 places. The proof does not make 55 checkouts and does not touch the real workshop's Stripe objects or content file.

## What it proves

The proof makes a scratch workshop with 2 places (you can pick 1 to 5). It then checks, in order, that

1. The key is a sandbox test key and the Stripe account is the pinned sandbox account.
2. The scratch workshop gets its product, price and payment link through the sync's own `observe`, `plan` and `apply`, with a limit of 2 and a count of 0. Every planned action passes `scratchOnly` first (see "Why the sync cannot touch a real object").
3. Two buyers pay through the real hosted Checkout, and each paid session matches the workshop file in amount, currency, link and account.
4. The site's own `/api/availability/<slug>` route then answers `known`, `limit` 2, `count` 2, `left` 0, `soldOut` true.
5. The page, built from the scratch workshop, shows "Sold out" after loading that answer.
6. A third buyer does not buy. No third paid session exists and the link's count stays at 2.
7. Every scratch object is archived and no scratch link is left active.
8. The real workshop's product, prices, links, test coupon and every active promotion code are the same as before the run (active flags, limits, counts, amounts, lookup keys, urls, redirect and sold-out messages, payment method types, redemption counts). The `real-before` step fails when the real product, a price or a link is missing, because "unchanged" would then prove nothing.

Any step that fails, or any step that never ran, makes the verdict FAIL.

## The command

```
STRIPE_SECRET_KEY=$(pass stripe/workshop/steph-sandbox-restricted) APP_ENV=development \
  npm run -s sandbox:capacity -- --capacity 2
```

`--out <folder>` is optional. The default is `evidence/capacity-proof/<runId>` under the repo root, which git ignores, so run output is never committed. The exit code is 0 for PASS and 1 for FAIL. A run takes a few minutes, most of it the build and the waits for Stripe.

## What it needs

- `STRIPE_SECRET_KEY`, a sandbox test key. A live key, a missing key and `APP_ENV=production` are refused before any call, and the message never shows the key.
- `APP_ENV` set to `development`, `preview` or `test`. The script sets `OFFLINE=false` and `STRIPE_ACCOUNT_ID` itself, for the scratch site only.
- The key must belong to the pinned sandbox account (`PINNED_ACCOUNTS` in `src/env/guard.ts`). Another account is refused.
- The permissions that `npm run stripe:sync -- --apply` and `npm run stripe:buy` already need, and read access to Checkout Sessions.
- Playwright Chromium, as for `stripe:buy`.

It is manual and sandbox only. It is not part of `verify` and not in CI, because no key goes to CI (rule 4).

## How the page is shown sold out

The deployed site cannot show another capacity, because the page and the places answer both come from the workshop files in the build. So the script copies the repo to a scratch folder with `scripts/lib/scratch-copy.mjs`, puts only the scratch workshop file in the copy's `src/content/workshops`, and builds that copy. It builds before any buyer pays, while the link is still active, because the page looks up the buy link at build time as the deployed page does. It then serves the build with `astro preview`, which answers the real availability route with a key in its environment. The preview talks to sandbox Stripe and reads the link's limit and count as the deployed route would.

A dev server was not used. In `astro dev` the page is rendered on each request, and once the link closes at its limit the lookup of an active link throws, so the page would fail instead of showing sold out.

The scratch workshop file is built by `scratchWorkshop` in `src/capacity/proof.ts`. It copies the real file and changes only the slug, title and lookup key (all start with `capacity-proof-` and the run id), the capacity, the status (`draft`, which sells), and it removes the early bird and turns the test booking off. No price, date or venue is typed again (rule 2).

## Which happens to the third checkout

The script waits until Stripe has closed the link (up to 40 seconds), then opens the link as a new buyer. Two outcomes are possible, and both count as "the third buyer cannot buy".

| Outcome in results.json | What the buyer sees | Why |
| --- | --- | --- |
| `not-offered` | "Sorry, <title> is sold out." and no card form | The link's limit is `restrictions.completed_sessions.limit`. When the count reaches it, Stripe sets the link inactive, and an inactive link shows its `inactive_message`. The sync sets that message in `inactiveMessage` in `src/stripe/desired.ts`. |
| `refused-at-submit` | The card form, then a banner that the link can no longer accept payments, with no charge | The link had not yet flipped to inactive when the form opened, so the form loaded. Stripe still refuses the payment at submit. |

`docs/decisions/capacity.md` (task 6.9) measured both. The `active` flag lagged the count by up to 5 seconds, a fresh open on a closed link showed only the sold-out text, and a session opened earlier was refused at submit with nothing charged. `docs/decisions/sandbox-buy.md` adds that the form can stay for about 10 seconds after the last place is paid. Because the script waits for the link to close first, `not-offered` is the expected outcome. `refused-at-submit` is accepted because it is the second way Stripe stops the buyer. A third buyer who reaches the thanks page, a paid third session, or a count above the limit is a FAIL.

The availability route and the page read the same limit and count. `readPlaces` in `src/availability/read.ts` sums the places each active link still has, and reports sold out when none are left.

## Why the sync cannot touch a real object

`npm run stripe:sync` plans one workshop at a time. The planner switches off an active promotion code on another coupon only when `ownsPromo` in `src/stripe/plan.ts` says the code is this workshop's: it is labelled for this workshop, or it has no workshop label and its coupon is managed by the sync or is named `test-<workshop>-<n>`. A labelled real promotion code is left alone, so the normal case plans no switch-off. The residual risk is a real code with no label on a managed coupon, which the scratch plan would still switch off. The proof does not rely on the planner for that, and does not call the CLI. `syncScratch` in `src/capacity/proof.ts` runs the same `observe`, `plan` and `apply`, and passes each round's actions through `scratchOnly(actions, prefix)`, which returns `allowed`, `dropped` and `refused`.

- A switch-off of a promotion code of another coupon is `dropped`. The count is printed and put in the `scratch-sync` detail. It is 0 when the real code is labelled, which is the normal case.
- Any other action on an object without the scratch prefix (a real product, price, link, coupon or promotion code) is `refused`. A round with a refusal applies nothing, the `scratch-sync` step fails and the run stops.
- The account-wide Link switch (`switchLinkOff` in `src/stripe/cli.ts`) is not run at all.

The before and after snapshot holds the whole observed objects (every field the gateway reads, so a field added to the model is compared without an edit): the real product, prices and links, the real test coupon, every promotion code of that coupon and every active promotion code of any coupon. `readReal` finds prices by the real and early lookup keys and by the real product, so a lookup key moved to another product shows. A change fails `real-after`.

## What it archives

At the end, in a `finally` block that also runs after a failure, the script archives (active false) only what `cleanupScope` returns for the prefix `capacity-proof-`. That is products whose id starts with `workshop-capacity-proof-`, prices whose lookup key or product starts with the prefix, and links whose `workshop` label starts with it. It also sweeps scratch objects left by an earlier crashed run. `cleanupScope` throws if the prefix is not the scratch prefix, if the real workshop wears the prefix, or if the selection holds any real product, price or link id. Afterwards the cleanup step reads again by the prefix and by the product, price and link ids this run recorded in `results.json`. A recorded id that is still active, or that cannot be read back, fails `cleanup` even if the prefix search missed it. Archiving goes through the existing gateway (`updateLink`, `setPriceActive`, `updateProduct`). The sync cannot archive a workshop whose file is gone, which is the gap named in `capacity.md`.

## What a run does not cover

- Ctrl-C or a kill skips the `finally` block (`die()` in `scripts/lib/scratch-copy.mjs` calls `process.exit`). The scratch objects, the preview process and the scratch copy stay behind until the next run, which sweeps every `capacity-proof-` object.
- Two runs at the same time are not safe. Cleanup takes the whole prefix, so each run archives the other's links while it is still buying. Run one at a time.
- A third checkout that shows neither the card form nor the refusal text "This link can no longer accept payments" is recorded as `inconclusive` and fails the step. After the third attempt the script reads the session list and the link count again for up to 10 seconds, and fails if either goes above the capacity.

## How to read results.json

- `verdict` is `PASS` or `FAIL`. It comes from `verdictOf`, which is `PASS` only when every step in `REQUIRED_STEPS` ran and passed.
- `steps` has one row per step with `id`, `expected`, `observed`, `verdict` and a short `detail`. A failed row shows what differed. The `detail` of `third-checkout` starts with `not-offered` or `refused-at-submit`; `bought` and `inconclusive` fail.
- `scratch` lists the ids of the scratch product, prices and links.
- `buyers` lists the test buyers (addresses at `example.com`) and whether each paid.
- `realSnapshotHashes` holds the sha256 of the real workshop's state before and after, and `realSnapshot` holds the state before. The two hashes must be equal. The `real-after` step lists any difference.
- `notes` holds anything the run wants a reader to know, such as how long the link took to close.

Next to it are `1-page-before.png`, `2-page-sold-out.png` and `3-third-checkout.png`. The files hold no key. The scrubber in `src/env/guard.ts` runs over the whole file before it is written.

## What the tests cover without a key

`tests/unit/capacity-proof.test.ts` covers the scratch file, key refusal, the cleanup scope, the snapshot comparison, `readReal`, the refusals of `scratchOnly` and the verdict with fake objects. `check:checks` has four seeded faults: `capacity proof: real id let into the cleanup scope`, `capacity proof: snapshot ignores the link count`, `capacity proof: scratch sync touches a real promo code` and `capacity proof: snapshot drops a price on another product`. The scratch sync and the archive run against `FakeStripe` there, with a real workshop synced first and checked byte for byte afterward. Nothing in `verify` runs Stripe or the browser steps, so the first keyed run is the first proof of those.
