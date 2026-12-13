---
name: verify-sync-planner
description: Formally check the Stripe sync planner (src/stripe/plan.ts, apply.ts, cli.ts). Use before and after any change to those files, to fake.ts, or to Action and Observed in model.ts, and whenever someone asks whether sync converges after a crash, can leave two buy links open, or can write to the wrong account.
---

# Verify the sync planner

**The question.** Whatever state Stripe is in, including a run that died half way, does running sync again always end with exactly one active price on one active link, and never leave a buyer able to pay both the old and the new price at once, and never write when the key belongs to another account than the pinned one?

Three promises are checked:

| Rule | Promise | Harm if broken |
| --- | --- | --- |
| P1 | After one clean run, even following up to two crashed runs, there is one active price (the file's amount, holding the lookup key), one active link on it, and the next plan is empty. | Sync gets stuck, or the page links to a closed or doubled buy link. |
| P2a | No write opens a link on the file's price while a link on another price is open. | A buyer pays the old price after the new one is live. |
| P2b | No write archives a price that an open link uses. | A buyer reaches a link that cannot check out. |
| P3 | A key from another account is rejected before any write. | Money or products land in the wrong Stripe account. |

## Run it

    npm run formal:sync

It takes about 40 seconds. `--quick` skips the five patched copies of the real code and prints seven lines. It needs Java and TLC through `mise` (`mise use -g java@temurin-25 http:tla2tools`).

It passes only when every line says `ok` (twelve lines, seven with `--quick`):

- The model (`formal/sync-planner/SyncPlanner.tla`, TLC) passes on the real order, and each of five planted bugs (`v1` to `v5` cfg files) breaks exactly the rule named for it.
- The real code, run against `FakeStripe` for every state in the bound with a crash after every write (`formal/sync-planner/harness.test.ts`), passes. Then five patched copies of `src/` (`variants.mjs`) each fail exactly the rule named for them.

A check that never failed proves nothing, so the five failures are part of a pass. If a variant stops failing, the check went blind. Do not delete the variant.

## Coverage

| File | What the check reads |
| --- | --- |
| `src/stripe/plan.ts` | the order of price, link close, link open, extras and stale price steps |
| `src/stripe/apply.ts` | `observe`, the write order, `createdPriceId` |
| `src/stripe/cli.ts` | the account pin before any write (`account.id !== pinned`) |
| `src/stripe/fake.ts` | `crashAfter`, key transfer, link close at the limit |

`formal/sync-planner/README.md` maps each model action to file and line, lists the bounds, and lists what is not modelled: coupon, promo and early bird, product rename, races inside Stripe, and more than 3 prices or 2 links.

**Last confirmed against commit `f9fbe39`.** If `git diff f9fbe39 -- src/stripe` is not empty, the check may describe old code. Run it. If it passes, compare the diff with the README table. Move the commit forward only once the model and the table describe the code at the new commit.

## When it fails

1. Read the failing model line with the `/statechart` skill, on `SyncPlanner.tla` with the failing cfg and `view.mjs`. It gives the shortest path in plain words.
2. Replay that path against the real code. The harness prints the smallest failing start state, crash point and write sequence. If the real code does not fail, the model is wrong: fix `SyncPlanner.tla`. If it fails, the code is wrong: fix `src/stripe`, never the property.
3. A failure on a `v*` line means the check can no longer see that bug. Fix the check, not the variant.

If you change the planner on purpose (a new action, a new order), change the model, the table in `README.md`, the harness and the variants together, then run all twelve lines.

## Known gap

A link that is closed on the file's price, with no open link, is left alone. That is how a sold-out link looks, and it is also how a link closed by hand in the Dashboard looks. P1 accepts it. `FORMAL_CLOSED_LINKS=1 npm run formal:sync -- --quick` shows the failing case. Decide this with the owner before tightening P1.
