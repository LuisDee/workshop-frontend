# Stripe sync planner: formal check

**Question.** Whatever state Stripe is in, including a run that died half way, does running sync again always end with exactly one active price on one active link, and never leave a buyer able to pay both the old and the new price at once, and never write when the key belongs to another account than the pinned one?

Leg A is the TLA+ model in this folder. Leg B (`harness.test.ts`, `variants.mjs`, `vitest.config.ts`) runs the real planner over the same bounded space.

## Files

| File | What it is |
| --- | --- |
| `SyncPlanner.tla` | The model. Init is every state in the bounded space. |
| `real.cfg` | The planner as written. Must pass. |
| `v1-open-before-close.cfg` ... `v5-no-pin-check.cfg` | One planted bug each. Each must break exactly the rule named below. |
| `view.mjs` | Plain-English labels for `statechart`. |

## Properties

| Rule in the model | Meaning |
| --- | --- |
| `P1_Converges` | When a run ends (finished or failed), exactly one price is active, it has the file's amount and holds the lookup key, there is exactly one active link and it is on that price, and planning again gives no steps. |
| `P2a_NoDoubleBuyWindow` | No write opens a link while a link on another price is open. |
| `P2b_NoStrandedLink` | No write archives a price that an open link uses. |
| `P3_PinnedAccountOnly` | Zero writes when the key belongs to another account than the pinned one. |
| `TypeOK` | The state stays inside the bounded space (one key holder at most). |

## Variants

| Id | File | Breaks | Toggle | Code change it stands for |
| --- | --- | --- | --- | --- |
| V1 | `v1-open-before-close.cfg` | P2a | `LinkOrder = "openFirst"` | `plan.ts:116-118` moved after the `createLink` branch |
| V2 | `v2-archive-price-first.cfg` | P2b | `PriceOrder = "first"` | `plan.ts:150-152` moved to the top of the actions |
| V3 | `v3-no-key-transfer.cfg` | P1 | `TransferKey = FALSE` | `plan.ts:68` set to `false` |
| V4 | `v4-duplicates-kept.cfg` | P1 | `CloseExtras = FALSE` | `plan.ts:146-148` removed |
| V5 | `v5-no-pin-check.cfg` | P3 | `PinCheck = FALSE` | `cli.ts:108-112` removed |

## Action to code mapping

| Action in `SyncPlanner.tla` | Code it mirrors |
| --- | --- |
| `Observe` (pin check, then read and plan) | pin: `cli.ts:107-112`. read: `apply.ts:6-29` (`priceHoldingKey` at `apply.ts:16` lists archived prices too). plan: `cli.ts:120`, `plan.ts:40` |
| `PlanFor` (the plan, in order) | `kept` `plan.ts:55-60`. `createPrice` `plan.ts:61-70`. `ours`/`current`/`superseded`/`primary`/`extras` `plan.ts:107-114`. close superseded `plan.ts:116-118`. open link `plan.ts:124-141`. close extras `plan.ts:146-148`. archive stale `plan.ts:150-152` |
| `CreatePrice` (moves the key; fails if the key is held and not transferred) | `apply.ts:56-66`, `fake.ts:122-137` |
| `DeactivateLink` | `apply.ts:107-109` |
| `CreateLink` (on the kept price, or the price this run just created) | `apply.ts:91-103` (`priceId ?? createdPriceId`) |
| `DeactivatePrice` | `apply.ts:67-69` |
| `Crash` (the run stops after any write, plan dropped) | `fake.ts:34-36`, `fake.ts:54`; real-code crash tests `tests/unit/stripe-sync.test.ts:172-205, 249-268` |
| `Finish` | `apply.ts:42-45`, `cli.ts:123` |
| `Rest` | none; the end state, so TLC does not report a deadlock |

## Scope

Modelled: one workshop whose product exists, the price steps and link steps of `plan()` in their real order, the key transfer, the account pin, and a run that dies after any write followed by new runs.

Bounds: up to 2 prices and 2 links at the start (3 of each after a run adds one), each price with amount good or bad, active or archived, holding the key or not (one holder at most), each link on any price and open or closed, key account pinned or other, `MaxCrashes = 2`. Prices and links are sequences, oldest first, so there are no empty slots in the middle. Leg B uses slots; the state sets match for 2 links and 3 prices but the model also adds a third link after an add.

Not modelled:

- Coupon, promo code and the early bird.
- Product creation and rename.
- Link limit, sales and carried sales. `createLink` is planned only when `want.limit - carried >= 1` (`plan.ts:123`); the model always plans it. Leg B checks the limit.
- Drift fields (redirect URL, inactive message, promotion codes, automatic tax, quantity). `updateLink` (`plan.ts:119-123`) changes none of price, active or key, so it is left out.
- Stripe-side races, retries, and anything another writer does between observe and apply.
- More than 3 prices or more than 2 links at the start.

Convergence allows one case that sync leaves alone by design: a link on the file's price that is closed and no open link. See "Findings".

## Findings about the real code

1. **A closed link on the current price is never reopened.** `plan.ts:124` creates a link only when `current.length === 0`. With a closed link on the kept price and nothing else, sync plans zero steps and no link is open. TLC finds this with the strict form of P1 in one step from that state. It is how a sold-out link looks (`fake.ts:42-43` closes a link at its limit), so `P1_Converges` accepts it. A link closed by hand in the Dashboard is treated the same. No crash makes this state, only an outside write or a sale.

No other bug in the real planner: `real.cfg` passes.

## Run it

Raw TLC, from a scratch folder with `SyncPlanner.tla` and the `.cfg` files copied in:

```sh
JAVA="$(mise which java --tool java@temurin-25)"
JAR="$(mise where http:tla2tools)/tla2tools.jar"
"$JAVA" -cp "$JAR" tlc2.TLC -workers 1 -metadir meta -config real.cfg SyncPlanner.tla
```

Change `-config` for each variant.

Read each result with the `/statechart` skill, using `SyncPlanner.tla`, the cfg and `view.mjs` from this folder.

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
