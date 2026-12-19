# Stripe sync planner: formal check

**Question.** Whatever state Stripe is in, including a run that died half way, does running sync again always end with exactly one active price on one active link, and never leave a buyer able to pay both the old and the new price at once, and never write when the key belongs to another account than the pinned one?

Leg A is the TLA+ model in this folder, for one run and for two runs that overlap, each holding its own clock, with buyers arriving
while they run. Leg B (`harness.test.ts`, `variants.mjs`, `vitest.config.ts`) runs the real planner over the same bounded space.

## Files

| File | What it is |
| --- | --- |
| `SyncPlanner.tla` | The model. Init is every state in the bounded space. |
| `real.cfg` | The planner as written. Must pass. |
| `v1-open-before-close.cfg` ... `v7-early-left-open.cfg` | One planted bug each. Each must break exactly the rule named below. |
| `race.cfg` | The real planner with one sale allowed while a run is in flight. Must pass. |
| `race-no-reobserve.cfg` | The same, with `ReObserve = FALSE` (the plan applied in one pass). It must break P4. |
| `race2.cfg` | Two runs at once, each with its own clock, one crash, one sale. The real planner. Must pass Q1 to Q3. |
| `race2-no-stamp.cfg`, `race2-stamp-closed-only.cfg`, `race2-no-final-check.cfg`, `race2-no-stamp-no-final-check.cfg` | One planted bug each on `race2.cfg`. Each must break the one rule named in "Two-run variants". |
| `race2-two-sales.cfg` | `race2.cfg` with two sales. Breaks Q1. This is a limit of the design, not a planted bug (see Findings). |
| `Fence.tla`, `fence.cfg`, `fence-no-check.cfg`, `fence-no-stamp-first.cfg`, `fence-old-worker.cfg` | A second, small model: the generation stamp that stops a Worker with an older workshop file from undoing a hand-run sync. It shares no definition with `SyncPlanner.tla`, so every cfg above is unaffected. See "The fence". |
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
| `Q1_PoolAtQuiescence` | Two-run configs. When every run has ended (so no sale is in flight), sellable places, which is sold plus the open places of active links, are at most the pool. |
| `Q2_NoEarlyOpenAfterLate` | When every run has ended and a run that held a clock after the cut-off ended normally, no early link is open. |
| `Q3_PlanEmptyAtQuiescence` | When every run has ended normally, planning again with the latest clock any run held gives no steps. A run that ended with an old clock is not asked to plan again with that clock: the account has moved on since. |

`P1` and `P5` are asked of each run that has ended, with the clock that run held. They are only listed in the single-run configs: with two runs
holding different clocks, a run's own end state says nothing about the other's.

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

## Two-run variants

`race2.cfg` has `NRuns = 2`, `SmallInit = TRUE`, `Stamp`, `StampIdle` and `FinalCheck` all `TRUE`. The planted variants turn one off.

| File | Toggle | Model breaks | What the toggle stands for |
| --- | --- | --- | --- |
| `race2-no-stamp.cfg` | `Stamp = FALSE` | Q2 | closing an early link after the cut-off does not write the stamp, and the plan ignores it. A run that holds an old clock reopens or recreates the early link after a run with a new clock finished |
| `race2-stamp-closed-only.cfg` | `StampIdle = FALSE` | Q2 | the stamp is written only on an early link that is open when the run closes it. A link already closed (sold out, or closed by an earlier run) is never stamped, so a run with an old clock can reopen it |
| `race2-no-final-check.cfg` | `FinalCheck = FALSE` | Q1 | `sync` ends when its plan is empty, without reading again after its last write |
| `race2-no-stamp-no-final-check.cfg` | both off | Q1 | the code before this task: no stamp, and `sync` ends without a last read |

Whether Q1 alone holds with the stamp off is not settled. The last read repairs the account before the last run ends, so a break is not
expected, but without the stamp the two runs can undo each other's work without end (each creates prices and links the other archives), so
the search never completes: TLC searched 56 million states with Q1 asked alone and found no break before I stopped it. What the stamp
buys, and the model shows, is Q2 and Q3.

## The fence

**Question.** Can a Worker that holds an older copy of the workshop file undo a hand-run sync?

`Fence.tla` models the account as four fields: `lim` (the places it can sell, set by the file; file 1 and file 2 differ in capacity,
2 and 1 places, the simplest thing a visitor can observe), `gen` (the generation stamp on the product), `earlyOpen` and `settled` (the
settle marker). There are three kinds of actor, in every interleaving:

- The laptop run holds file 2 and makes two writes: the stamp, then the capacity.
- The deploy lands after the laptop run has finished (`preview:deploy` syncs, builds, deploys). It changes the file the Worker is bundled with from 1 to 2.
- Worker runs, one at a time, up to 3, each taking the bundled file when it starts and keeping it to its end. Each run reads up to 4 times
  (first read, each re-read, the last settle read), and each read is followed by one write planned from what it read. The Worker
  compares the stamp with its file after every read and ends with no further write when they differ. When they match it may only close the
  early link (once the cut-off has passed), move its places to the standard link (which writes the limit its file's capacity gives), and
  set the settle marker.

| Rule | Meaning |
| --- | --- |
| `F1_StopsOnMismatch` | After a Worker read that sees a stamp different from its file, that run writes nothing more. |
| `F2_FileTwoWins` | At quiescence (laptop run finished, deploy landed, one Worker run that started after both has ended, none in flight) the account's limit is file 2's capacity, so sellable places are at most file 2's. |
| `F3_ClockOnly` | The Worker never takes an action outside the clock-only set (close the early link, move its places, settle marker). |

| File | Toggle | Model breaks | What the toggle stands for |
| --- | --- | --- | --- |
| `fence.cfg` | none | passes F1 to F3 | the design |
| `fence-no-check.cfg` | `Check = FALSE` | F1 (F2 as well, when asked alone) | the Worker skips the stamp comparison. A stale Worker keeps writing after the laptop run: it moves places with file 1's capacity and sets the settle marker, so a later Worker with file 2 finds nothing to do |
| `fence-no-stamp-first.cfg` | `StampFirst = FALSE` | F2 | the laptop writes the stamp last. A Worker read between the capacity write and the stamp matches file 1, writes file 1's capacity back and sets the settle marker; the stamp lands after, and nothing later repairs it |
| `fence-old-worker.cfg` | `Check = FALSE`, `ClockOnly = FALSE` | F3 | the Worker before this change: no comparison and it may write a capacity. Added to show what the clock-only set adds. F2 alone still passes here, because a Worker run with file 2 after the deploy writes the capacity back. The harm is in the minute before the deploy lands, which F2 does not ask about |

**What the model leaves out.**

- **The residual window.** A Worker's read and its later write are separate steps, so a write planned from a read that matched can land
  after the stamp changed. The model allows one such write: a run's write may land at most one laptop write after its read. With the
  stamp written first, that one write falls between the stamp and the capacity write and the capacity write then overrides it. A write
  that lands after the whole laptop run (two or more laptop writes after the read) is cut by the `Abandon` step and is not checked. In the
  real system it would write the old file's capacity (for moving places) or set the settle marker after the sync finished, and the next
  Worker tick with the same stale file reads the mismatch and writes nothing, so the account stays as that write left it until the
  Worker is deployed with the new file or the sync runs again. That requires a Worker request to be slower than the whole laptop run
  between its read and its write. It is not shown to be impossible.
- The hash. Only equality of the stamp and the file's generation is modelled, so a collision, a file that changes without changing its
  hash, and the canonical form of the file are not.
- Worker runs overlapping each other. The model runs one at a time (a cron tick starts only after the last one ended).
- The laptop run crashing half way, a second laptop run, and file changes other than capacity (price, deadline, cancelled). They follow
  the same shape (a limit or state the file sets and a stale write can put back) but are not modelled.
- Sold places, the two tiers, the planner's price and link steps and their order. `lim` stands for the sellable places. `SyncPlanner.tla` covers the planner.
- The clock: the cut-off passes at any moment, and a run reads it at each read.

## Action to code mapping

Line numbers are not kept here. Search for the name.

| Action in `SyncPlanner.tla` | Code it mirrors |
| --- | --- |
| `Observe(r)` (take the run's clock, pin check, then read and plan) | clock in `desiredFrom`, taken once when the run starts, so it can be old by the first read. pin in `connect.ts` `connectGateway`. read in `apply.ts` `observe`. plan in `plan.ts` `plan` |
| `PlanFor`, `PriceStepsFor` | `kept` and `createPrice` per tier in `plan.ts`; the clock decides which tiers `desiredFrom` returns |
| `ShareOf`, `StdShare` | `shares` in `plan.ts` |
| `LinkStepsFor` | the per tier loop in `plan.ts`: close links of a tier with no share, close superseded links, update, reopen or create the primary link, close extras |
| `LowerFirst` | `lowerFirst` in `plan.ts` |
| `CreatePrice` (moves the key; fails if the key is held and not transferred) | `apply.ts` `createPrice`, `fake.ts` `createPrice` |
| `Eff` (an early link with the stamp makes the plan treat the cut-off as passed, whatever the run's clock) | the plan rule that drops the early tier when an early link carries the stamp for the current deadline |
| `CleanupSteps` (the last step: a stamped, closed early link whose settle marker differs from its stamp gets `early_settled` set to the stamp; metadata only, no limit is written) | the cleanup step of the plan |
| `DeactivateLink` (one write: `active = false` and, for an early link after the cut-off, the stamp) | `apply.ts` `deactivateLink` |
| `DeactivateLink`, `SetLimit`, `CreateLink` | `apply.ts` `deactivateLink`, `updateLink`, `createLink`. `SetLimit` closes a link whose count reaches the new limit, which Stripe does (measured, task 6.15) |
| `DeactivatePrice` | `apply.ts` `deactivatePrice` |
| `Tick` (the clock passes the cut-off at any moment) | `now` in `desiredFrom` |
| `Sell` (a buyer completes while a run is in flight; Stripe closes the link at its limit) | none; the `race` and `race2` cfg files only |
| `ReadAgain(r)` (after the closing steps, and after its last write, read the account and plan again; a plan with no steps ends the run) | `apply.ts` `sync`, `plan.ts` `closingSteps` |
| `Crash` (the run stops after any write, plan dropped) | `fake.ts` `crashAfter` |
| `Finish(r)` (only when `FinalCheck = FALSE`) | `apply.ts`, `cli.ts` |
| `Rest` | none; the end state, so TLC does not report a deadlock |

`Fence.tla`: `LaptopWrite` is the hand sync's first write (the stamp on the product) and its capacity write. `Read` is each observe in `sync` with
the fence (first, each re-observe, the settle read), and a mismatch is `StaleBundle`. `PlanFrom` is the clock-only plan. `WorkerWrite` is one
write. `Deploy` is the bundle going live.

## Scope

Modelled: one workshop whose product exists, two tiers, the price steps and link steps of `plan()` in their real order, the
share rule (the standard link keeps one place only while two or more are left, the early link takes the last place), lower
before raise, the key transfer, the account pin, the clock passing the cut-off at any moment, and a run that dies after any
write followed by new runs.

Two runs (`NRuns = 2`): each has its own clock, its own phase and its own plan taken from its own read. A run takes its clock once, when
it starts, and the clock may be old (before the cut-off) when the real clock has already passed it, so the two clocks can be one before
and one after, or both on the same side, in every combination. Each write to Stripe is one atomic step and each read is a separate
step, so TLC explores every interleaving of the reads and writes of the two runs. A write is never refused: Stripe has no
compare-and-swap, so a write made from a plan that is out of date lands as written. The real window between a run's last read and a
write is one HTTP call. The model does not shrink that window to nothing; it lets any number of steps of the other run and any sale fall
between a read and a write. A run's last read is repaired only by the run's own read after its last write (`FinalCheck`), and the model
shows what that does and does not repair (Findings).

Bounds: pool of 2, up to 2 prices and 2 links at the start (4 of each after a run adds some), each price with a tier, the
file's amount or not, active or archived, holding its tier's key or not, each link with a tier, a price, open or closed and a
count and limit from the set (0,1), (0,2), (1,1), (1,2), key account pinned or other (other only with an empty account),
`MaxCrashes = 2`. The two-run configs start smaller (`SmallInit = TRUE`): the two prices on sale holding the key, one early link and one
standard link, each open or closed with a count and limit from the set above, never selling more than the pool, `MaxCrashes = 1`,
`MaxSells = 1`. Prices and links are sequences, oldest first. Leg B uses slots; its bounds are a pool of 3 and the link
states listed in `harness.test.ts`.

Not modelled:

- Product creation and rename, promotion codes.
- Drift fields other than the limit (redirect URL, inactive message, payment methods, automatic tax, quantity, waiver).
- The sale of a link during a run, except in the `race` and `race2` cfg files. A sale on a link already deactivated, before Stripe sees the deactivation, is not modelled.
- Stripe-side races, retries, and anything another writer does between observe and apply.
- More than 2 prices or 2 links at the start, or a pool above 3. In the two-run configs: an account with no early link or a duplicate link at the start, a pool above 2, more than one crash, more than one sale (see Findings).
- Leg B does not cover the stamp, the cleanup step, the last read or two runs. It runs the real planner over single-run states.

## Findings about the real code

**Closed, money.** A sale that landed between observe and the write that closes or lowers a link could leave more
sellable places than the pool. `race-no-reobserve.cfg` finds the shortest case: a superseded standard link with its last
place open is closed by the plan, a buyer takes that place first, and the new standard link is created with a limit worked
out before the sale. Two places are then sold and a third can be sold. `sync` now runs the closing steps first, reads the
account again and plans again; `race.cfg` passes `P4_ShareHolds` with one sale in flight, and `tests/unit/stripe-race.test.ts`
injects the sale into the fake. A session already open on a link being deactivated is outside the model; measured in the sandbox, it cannot pay once the link is deactivated (`docs/evidence/6.15/open-session/README.md`). A press inside the instant of the write is not measured.

**Open, money.** Two sales break Q1 with two runs. `race2-two-sales.cfg` finds a case at depth 12. A run with an old clock reads and
plans to reopen the early link for its last place. A run with a new clock reads and plans to give the standard link the one place left.
The first run writes, a buyer takes the early place, and the pool is sold out; that run reads again and ends. The second run then writes
its out-of-date plan: it closes the early link and reopens the standard link with one place open. A second buyer takes it, so 3 places
are sold from a pool of 2. Nothing a run writes afterwards can take a sold place back. One run alone does not do this (the same cfg
with `NRuns = 1` passes with two sales), and with one sale the second run's last read lowers the stale limit before anyone else buys.
The cause is the missing compare-and-swap: a write from a plan read before another run's writes and a sale is not refused. What the
fix gives is a pool that holds at the end after one sale; it does not protect against a second sale inside that window.

**Open, stamp needs a link.** The stamp sits on an early link, so it protects only when one exists. With no early link at all, a run
after the cut-off has nothing to stamp, and a run with an old clock that ends later creates the early price (and, with places left, the
early link) after the cut-off. TLC found this (Q3, then Q2) with a start that had no early link, in an earlier version of `SmallInit`;
the cfg is not kept. In practice an early link exists once any run before the cut-off has synced. Writing the stamp on the early price
or in the content file would cover the rest; that is not modelled.

**Fix needed beyond the plain description (modelled as `StampIdle`).** An early link that is already closed when the run after the
cut-off reads (sold out, or closed by an earlier run) has no write that closes it, so the stamp is never written, and a run with an old
clock can reopen it. `race2-stamp-closed-only.cfg` finds it. The model stamps such a link too (a write that sets only the stamp). The
real code needs the same.

## Run it

Raw TLC, from a scratch folder with `SyncPlanner.tla` and the `.cfg` files copied in. `-workers auto` is the number of cores:

```sh
JAVA="$(mise which java --tool java@temurin-25)"
JAR="$(mise where http:tla2tools)/tla2tools.jar"
"$JAVA" -cp "$JAR" tlc2.TLC -workers auto -metadir meta -config real.cfg SyncPlanner.tla
```

Change `-config` for each variant. `race.cfg` needs about 40 million states, so give it a few minutes and several workers. Read each result with the `/statechart` skill, using `SyncPlanner.tla`, the cfg and `view.mjs` from this folder.

## Results

Measured on one run each, TLC 2.19 (tla2tools 1.7.4 jar), `-workers 8` on a 12 core machine that was running other work, so the times
are rough. Before this change `real.cfg` measured 10,107,985 distinct states, depth 21, 332 s on one worker (the figures in the old table, 14,170
states, were from a smaller model).

| Config | Result | Distinct states | Depth | Time |
| --- | --- | --- | --- | --- |
| `real.cfg` | passes, search complete | 14,358,568 (185,490 initial) | 27 | 88.7 s |
| `race.cfg` | passes, search complete | 40,408,433 | 31 | 217.6 s |
| `race-no-reobserve.cfg` | P4 violated | 4,254,376 when stopped | 5 | 16.8 s |
| `v1-open-before-close.cfg` | P2a violated | 975,303 when stopped | 3 | 5.0 s |
| `v2-archive-price-first.cfg` | P2b violated | 562,902 when stopped | 3 | 3.3 s |
| `v3-no-key-transfer.cfg` | P1 violated | 560,732 when stopped | 3 | 3.4 s |
| `v4-duplicates-kept.cfg` | P1 violated | 415,802 when stopped | 2 | 2.6 s |
| `v5-no-pin-check.cfg` | P3 violated | 603,686 when stopped | 3 | 3.9 s |
| `v6-raise-before-lower.cfg` | P4 violated | 976,157 when stopped | 3 | 5.8 s |
| `v7-early-left-open.cfg` | P5 violated | 564,202 when stopped | 3 | 3.9 s |
| `race2.cfg` | passes, search complete | 320,088 (66 initial) | 35 | 3.3 s |
| `race2-no-stamp.cfg` | Q2 violated | 67,536 when stopped | 11 | 1.8 s |
| `race2-stamp-closed-only.cfg` | Q2 violated | 73,728 when stopped | 11 | 1.6 s |
| `race2-no-final-check.cfg` | Q1 violated | 22,782 when stopped | 8 | 1.1 s |
| `race2-no-stamp-no-final-check.cfg` | Q1 violated | 20,592 when stopped | 8 | 1.0 s |
| `race2-two-sales.cfg` | Q1 violated | 126,183 when stopped (2 workers) | 12 | 4.0 s |
| `fence.cfg` | passes, search complete | 331 | 15 | 0.6 s |
| `fence-no-check.cfg` | F1 violated | 150 when stopped | 11 | 0.6 s |
| `fence-no-stamp-first.cfg` | F2 violated | 421 (search complete, a state breaks it) | 17 | 0.7 s |
| `fence-old-worker.cfg` | F3 violated | 169 when stopped | 13 | 0.6 s |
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

### Two-run variants

Each start is a state the model picked: both prices on sale holding the key, one early link and one standard link.

#### race2-no-stamp breaks Q2 (no early link open after a late run)

1. The early link is closed with one place and no sale; the standard link is open. The cut-off passes.
2. Run 1, holding a clock from before the cut-off, reads and plans to lower the standard link by one place. Run 2, holding a clock after the cut-off, reads and plans to archive the early price.
3. Run 2 archives the early price and ends. Run 1 lowers the standard link, reads again, finds no early price and plans to create one, creates it and opens an early link, and ends.
4. The cut-off has passed, run 2 ended after it, and an early link is open.

`race2-stamp-closed-only` is the same shape with the stamp on: the early link was closed before run 2 read, so run 2 closes nothing and writes no stamp.

#### race2-no-final-check breaks Q1 (pool at quiescence)

1. The early link is open with one place. The standard link is closed with no sale. Both clocks are before the cut-off.
2. Run 1 reads and plans to reopen the standard link. A buyer takes the early place, which closes the early link.
3. Run 2 reads and plans to reopen the early link with a limit of 2.
4. Both runs write their plans and end at once, because neither reads again. One place is sold and two are open, in a pool of 2.

#### race2-two-sales breaks Q1 (pool at quiescence)

See Findings, "Open, money".
