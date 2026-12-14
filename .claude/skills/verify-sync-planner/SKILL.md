---
name: verify-sync-planner
description: Formally check the Stripe sync planner (src/stripe/plan.ts, apply.ts, cli.ts). Use before and after any change to those files, to fake.ts, or to Action and Observed in model.ts, and whenever someone asks whether sync converges after a crash, can leave two buy links open, or can write to the wrong account.
---

# Verify the sync planner

**The question.** Whatever state Stripe is in, including a run that died half way, does running sync again always end with exactly one active price on one active link, and never leave a buyer able to pay both the old and the new price at once, and never write when the key belongs to another account than the pinned one?

Six promises are checked. P1 also covers the share rule: each open link's limit is its count plus its share.

| Rule | Promise | Harm if broken |
| --- | --- | --- |
| P1 | After one clean run, even following up to two crashed runs, each tier the clock wants has one active price (the file's amount, holding its lookup key) and, when it has a share, one open link on it, and the next plan is empty. | Sync gets stuck, or the page links to a closed or doubled buy link. |
| P2a | No write opens a link on the file's price while a link of the same tier on another price is open. | A buyer pays the old price after the new one is live. |
| P2b | No write archives a price that an open link uses. | A buyer reaches a link that cannot check out. |
| P3 | A key from another account is rejected before any write. | Money or products land in the wrong Stripe account. |
| P4 | No write raises the places that can still be sold above the one pool of places (lower before raise). | Two links together sell more places than exist. |
| P5 | After the cut-off no early link or early price stays open. | A buyer pays the early price after the deadline. |

## Run it

    npm run formal:sync

It takes about 2 minutes. `--quick` skips the seven patched copies of the real code and prints ten lines. It needs Java and TLC through `mise` (`mise use -g java@temurin-25 http:tla2tools`).

It passes only when every line says `ok` (seventeen lines, ten with `--quick`):

- The model (`formal/sync-planner/SyncPlanner.tla`, TLC) passes on the real order and with one sale in flight (`race.cfg`), each of seven planted bugs (`v1` to `v7` cfg files) breaks exactly the rule named for it, and `race-no-reobserve.cfg` (plan applied in one pass) breaks P4.
- The real code, run against `FakeStripe` for every state in the bound with a crash after every write (`formal/sync-planner/harness.test.ts`), passes. Then seven patched copies of `src/` (`variants.mjs`) each fail exactly the rules named for them.

A check that never failed proves nothing, so the failures are part of a pass. If a variant stops failing, the check went blind. Do not delete the variant.

## Coverage

| File | What the check reads |
| --- | --- |
| `src/stripe/plan.ts` | the order of price, link close, link open, extras and stale price steps |
| `src/stripe/apply.ts` | `observe`, the write order, `createdPriceId` |
| `src/stripe/cli.ts` | the account pin before any write (`account.id !== pinned`) |
| `src/stripe/fake.ts` | `crashAfter`, key transfer, link close at the limit |

`formal/sync-planner/README.md` maps each model action to file and line, lists the bounds, and lists what is not modelled: product rename, drift fields other than the limit, races inside Stripe, and more than 2 prices or 2 links at the start.

**Last confirmed against commit `b2c5a93`.** If `git diff b2c5a93 -- src/stripe` is not empty, the check may describe old code. Run it. If it passes, compare the diff with the README table. Move the commit forward only once the model and the table describe the code at the new commit.

## When it fails

1. Read the failing model line with the `/statechart` skill, on `SyncPlanner.tla` with the failing cfg and `view.mjs`. It gives the shortest path in plain words.
2. Replay that path against the real code. The harness prints the smallest failing start state, crash point and write sequence. If the real code does not fail, the model is wrong: fix `SyncPlanner.tla`. If it fails, the code is wrong: fix `src/stripe`, never the property.
3. A failure on a `v*` line means the check can no longer see that bug. Fix the check, not the variant.

If you change the planner on purpose (a new action, a new order), change the model, the table in `README.md`, the harness and the variants together, then run all seventeen lines.

## Closed links

The planner reopens a closed link on the file's price when it has places left (`switchedOff` in `plan.ts`). A link that sold out stays closed. `FORMAL_CLOSED_LINKS=1 npm run formal:sync -- --quick` adds the closed-link start states to the real-code run.
