# Capacity proof

This page explains how to show that the last place sells and the next buyer cannot buy. The real workshop has 55 places. The proof does not make 55 checkouts and does not touch the real workshop's Stripe objects or content file.

## What it proves

The proof makes a scratch workshop with 2 places (you can pick 1 to 5). It then checks, in order, that

1. The key is a sandbox test key and the Stripe account is the pinned sandbox account.
2. The scratch workshop gets its product, price and payment link only through the sync, with a limit of 2 and a count of 0.
3. Two buyers pay through the real hosted Checkout, and each paid session matches the workshop file in amount, currency, link and account.
4. The site's own `/api/availability/<slug>` route then answers `known`, `limit` 2, `count` 2, `left` 0, `soldOut` true.
5. The page, built from the scratch workshop, shows "Sold out" after loading that answer.
6. A third buyer does not buy. No third paid session exists and the link's count stays at 2.
7. Every scratch object is archived and no scratch link is left active.
8. The real workshop's product, prices and links, with their active flags, limits and counts, are the same as before the run.

Any step that fails, or any step that never ran, makes the verdict FAIL.

## The command

```
STRIPE_SECRET_KEY=$(pass stripe/workshop/sandbox-restricted) APP_ENV=development \
  npm run -s sandbox:capacity -- --capacity 2 --out <folder>
```

`--out` is required. The exit code is 0 for PASS and 1 for FAIL. A run takes a few minutes, most of it the build and the waits for Stripe.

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

## What it archives

At the end, in a `finally` block that also runs after a failure, the script archives (active false) only what `cleanupScope` returns for the prefix `capacity-proof-`. That is products whose id starts with `workshop-capacity-proof-`, prices whose lookup key or product starts with the prefix, and links whose `workshop` label starts with it. It also sweeps scratch objects left by an earlier crashed run. `cleanupScope` throws if the prefix is not the scratch prefix, if the real workshop wears the prefix, or if the selection holds any real product, price or link id. Archiving goes through the existing gateway (`updateLink`, `setPriceActive`, `updateProduct`). The sync cannot archive a workshop whose file is gone, which is the gap named in `capacity.md`.

## How to read results.json

- `verdict` is `PASS` or `FAIL`. It comes from `verdictOf`, which is `PASS` only when every step in `REQUIRED_STEPS` ran and passed.
- `steps` has one row per step with `id`, `expected`, `observed`, `verdict` and a short `detail`. A failed row shows what differed. The `detail` of `third-checkout` starts with `not-offered` or `refused-at-submit`.
- `scratch` lists the ids of the scratch product, prices and links.
- `buyers` lists the test buyers (addresses at `example.com`) and whether each paid.
- `realSnapshotHashes` holds the sha256 of the real workshop's state before and after, and `realSnapshot` holds the state before. The two hashes must be equal. The `real-after` step lists any difference.
- `notes` holds anything the run wants a reader to know, such as how long the link took to close.

Next to it are `1-page-before.png`, `2-page-sold-out.png` and `3-third-checkout.png`. The files hold no key. The scrubber in `src/env/guard.ts` runs over the whole file before it is written.

## What the tests cover without a key

`tests/unit/capacity-proof.test.ts` covers the scratch file, key refusal, the cleanup scope, the snapshot comparison and the verdict with fake objects. `check:checks` has two seeded faults, `capacity proof: real id let into the cleanup scope` and `capacity proof: snapshot ignores the link count`. Nothing in `verify` runs Stripe or the browser steps, so the first keyed run is the first proof of those.
