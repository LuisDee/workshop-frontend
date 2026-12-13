# Stripe sync planner: formal check

**Question.** Whatever state Stripe is in, including a run that died half way, does running sync again always end with exactly one active price on one active link, and never leave a buyer able to pay both the old and the new price at once, and never write when the key belongs to another account than the pinned one?

Leg A is the TLA+ model in this folder. Leg B (`harness.test.ts`, `variants.mjs`, `vitest.config.ts`) runs the real planner over the same bounded space.

## Files

| File | What it is |
| --- | --- |
| `SyncPlanner.tla` | The model. Init is every state in the bounded space. |
| `real.cfg` | The planner as written. Must pass. |
| `v1-open-before-close.cfg` ... `v7-early-left-open.cfg` | One planted bug each. Each must break exactly the rule named below. |
| `race.cfg` | The real planner with one sale allowed while a run is in flight. Must pass. |
| `race-no-reobserve.cfg` | The same, with `ReObserve = FALSE` (the plan applied in one pass). It must break P4. |
| `view.mjs` | Plain-English labels for `statechart`. |

## Properties

| Rule in the model | Meaning |
| --- | --- |
| `P1_Converges` | When a run ends with no sale in flight, each tier the clock wants has one active price with the file's amount holding its key. A wanted tier with a share has one open link on that price whose limit is its count plus its share. Planning again gives no steps. |
| `P2a_NoDoubleBuyWindow` | No write opens a link while another link of the same tier is open on a different price. |
| `P2b_NoStrandedLink` | No write archives a price that an open link uses. |
| `P3_PinnedAccountOnly` | Zero writes when the key belongs to another account than the pinned one. |
| `P4_ShareHolds` | No write raises the places that can still be sold (open links up to their limit, closed links as sold) above the pool, unless it was already above. This is "the limits never sum above capacity after any single write", and it is what makes lower before raise matter. |
| `P5_EarlyDeadAfterCutoff` | A run that planned after the cut-off leaves no open early link. |
| `TypeOK` | The state stays inside the bounded space. |

## Variants

| Id | File | Model breaks | Real code breaks | Toggle | Code change it stands for |
| --- | --- | --- | --- | --- | --- |
| V1 | `v1-open-before-close.cfg` | P2a | P2a, P4 | `LinkOrder = "openFirst"` | `lowerFirst` returns the link closes after every other step |
| V2 | `v2-archive-price-first.cfg` | P2b | P2b | `PriceOrder = "first"` | the stale price loop moved to the top of the actions |
| V3 | `v3-no-key-transfer.cfg` | P1 | P1 | `TransferKey = FALSE` | `transferLookupKey` set to `false` |
| V4 | `v4-duplicates-kept.cfg` | P1 | P1, P4 | `CloseExtras = FALSE` | the `extras` loop removed |
| V5 | `v5-no-pin-check.cfg` | P3 | P3 | `PinCheck = FALSE` | the account pin removed from `cli.ts` |
| V6 | `v6-raise-before-lower.cfg` | P4 | P4 | `LowerLimits = FALSE` | an `updateLink` limit change counts as 0 in `lowerFirst`, so a lowered limit keeps its place in the plan |
| V7 | `v7-early-left-open.cfg` | P5 | P2b, P4, P5 | `CloseDeadTier = FALSE` | the loop that closes the links of a tier the clock no longer wants is skipped (a tier with share 0 is still closed) |

Each variant cfg lists only TypeOK and the one property in the "Model breaks" column, so TLC reports one rule. In the real
code the same patch can trip a second property: closing the old link after opening the new one (V1) and leaving the early
link open while the standard link takes the whole pool (V7) also raise the sellable places above the pool. A duplicate link
left open (V4) keeps its places on top of the primary link's share. V7 archives the early price under the early link that
stayed open, which is P2b.

## Action to code mapping

Line numbers are not kept here. Search for the name.

| Action in `SyncPlanner.tla` | Code it mirrors |
| --- | --- |
| `Observe` (pin check, then read and plan) | pin in `cli.ts` `connect`. read in `apply.ts` `observe`. plan in `plan.ts` `plan` |
| `PlanFor`, `PriceStepsFor` | `kept` and `createPrice` per tier in `plan.ts`; the clock decides which tiers `desiredFrom` returns |
| `ShareOf`, `StdShare` | `shares` in `plan.ts` |
| `LinkStepsFor` | the per tier loop in `plan.ts`: close links of a tier with no share, close superseded links, update, reopen or create the primary link, close extras |
| `LowerFirst` | `lowerFirst` in `plan.ts` |
| `CreatePrice` (moves the key; fails if the key is held and not transferred) | `apply.ts` `createPrice`, `fake.ts` `createPrice` |
| `DeactivateLink`, `SetLimit`, `CreateLink` | `apply.ts` `deactivateLink`, `updateLink`, `createLink`. `SetLimit` closes a link whose count reaches the new limit, which Stripe does (measured, task 6.15) |
| `DeactivatePrice` | `apply.ts` `deactivatePrice` |
| `Tick` (the clock passes the cut-off at any moment) | `now` in `desiredFrom` |
| `Sell` (a buyer completes while a run is in flight; Stripe closes the link at its limit) | none; the `race` cfg files only |
| `ReObserveStep` (after the closing steps, read the account and plan again) | `apply.ts` `sync`, `plan.ts` `closingSteps` |
| `Crash` (the run stops after any write, plan dropped) | `fake.ts` `crashAfter` |
| `Finish` | `apply.ts`, `cli.ts` |
| `Rest` | none; the end state, so TLC does not report a deadlock |

## Scope

Modelled: one workshop whose product exists, two tiers, the price steps and link steps of `plan()` in their real order, the
share rule (the standard link keeps one place only while two or more are left, the early link takes the last place), lower
before raise, the key transfer, the account pin, the clock passing the cut-off at any moment, and a run that dies after any
write followed by new runs.

Bounds: pool of 2, up to 2 prices and 2 links at the start (4 of each after a run adds some), each price with a tier, the
file's amount or not, active or archived, holding its tier's key or not, each link with a tier, a price, open or closed and a
count and limit from the set (0,1), (0,2), (1,1), (1,2), key account pinned or other (other only with an empty account),
`MaxCrashes = 2`. Prices and links are sequences, oldest first. Leg B uses slots; its bounds are a pool of 3 and the link
states listed in `harness.test.ts`.

Not modelled:

- Product creation and rename, promotion codes.
- Drift fields other than the limit (redirect URL, inactive message, payment methods, automatic tax, quantity, waiver).
- The sale of a link during a run, except in the `race` cfg files. A sale on a link already deactivated, before Stripe sees the deactivation, is not modelled.
- Stripe-side races, retries, and anything another writer does between observe and apply.
- More than 2 prices or 2 links at the start, or a pool above 3.

## Findings about the real code

**Closed, money.** A sale that landed between observe and the write that closes or lowers a link could leave more
sellable places than the pool. `race-no-reobserve.cfg` finds the shortest case: a superseded standard link with its last
place open is closed by the plan, a buyer takes that place first, and the new standard link is created with a limit worked
out before the sale. Two places are then sold and a third can be sold. `sync` now runs the closing steps first, reads the
account again and plans again; `race.cfg` passes `P4_ShareHolds` with one sale in flight, and `tests/unit/stripe-race.test.ts`
injects the sale into the fake. A session already open on a link being deactivated is outside the model; measured in the sandbox, it cannot pay once the link is deactivated (`docs/evidence/6.15/open-session/README.md`). A press inside the instant of the write is not measured.

## Run it

Raw TLC, from a scratch folder with `SyncPlanner.tla` and the `.cfg` files copied in:

```sh
JAVA="$(mise which java --tool java@temurin-25)"
JAR="$(mise where http:tla2tools)/tla2tools.jar"
"$JAVA" -cp "$JAR" tlc2.TLC -workers auto -metadir meta -config real.cfg SyncPlanner.tla
```

Change `-config` for each variant. Read each result with the `/statechart` skill, using `SyncPlanner.tla`, the cfg and `view.mjs` from this folder.

## Results

Measured on one run each, TLC 1.7.4, one worker.

| Config | Result | Distinct states | Time |
| --- | --- | --- | --- |
| `real.cfg` | passes, search complete, depth 13 | 14,170 (2,130 initial) | 4.7 s wall |
| `v1-open-before-close.cfg` | P2a violated | 4,522 when stopped | 2.4 s |
| `v2-archive-price-first.cfg` | P2b violated | 4,309 when stopped | 2.0 s |
| `v3-no-key-transfer.cfg` | P1 violated | 4,277 when stopped | 2.7 s |
| `v4-duplicates-kept.cfg` | P1 violated | 4,326 when stopped | 4.2 s |
| `v5-no-pin-check.cfg` | P3 violated | 4,263 when stopped | 2.9 s |

## Counterexamples

Real chart: not drawn. TLC counts 14,170 states on `real.cfg`, over the 500 state budget, so `statechart` writes no `chart.mmd` and only reports that every rule holds. The model starts from every state in the space, so the full graph is large by design. The only step hidden by `view.mjs` is `Rest`, which changes nothing.

Each path is the shortest one `statechart` reports. Each starts from a state the model picked, not from an empty account.

### V1 open before close breaks P2a (no double buy window)

1. Stripe has price 1 archived and price 2 on sale holding the key, both with the file's amount. Link 1 is open on price 1.
2. You run sync. It reads Stripe and plans its writes.
3. Sync opens a new link, link 2, on price 2. Link 1 is still open, so a buyer can pay through either price.

### V2 archive price first breaks P2b (no stranded link)

1. Stripe has price 1 on sale with the file's amount. Link 1 is open on price 1.
2. You run sync. It reads Stripe and plans to archive stale prices before anything else.
3. Sync archives price 1. Link 1 is still open on an archived price.

### V3 no key transfer breaks P1 (converges)

1. Stripe has price 1, archived, with the file's amount, holding the lookup key. No links.
2. You run sync. It reads Stripe and plans to create a price without moving the key.
3. Sync tries to create the new price. Stripe refuses because price 1 still holds the key. The run fails with an error, and no price is on sale.

### V4 duplicates kept breaks P1 (converges)

1. Stripe has price 1 on sale with the file's amount, holding the key. Link 1 and link 2 are both open on price 1.
2. You run sync. It reads Stripe and plans nothing, because it no longer closes extra links.
3. The run reaches the end of its plan and finishes. Two links are still open.

### V5 no pin check breaks P3 (pinned account only)

1. The key belongs to another account. That account has no prices and no links.
2. You run sync. It does not check the account, so it reads Stripe and plans to create a price.
3. Sync creates the new price in the other account and moves the lookup key to it. This is a write with the wrong key.
