---
name: verify-availability
description: Formally check what the workshop page promises against Stripe (src/availability, src/lib/availability-line.ts, price.ts, seo.ts, workshop-block.ts). Use before and after any change to those files or to the sync that sets the link limits, and whenever someone asks whether the page can say sold out while places remain, show a places count it does not know, or show a price lower than checkout charges.
---

# Verify the availability line and the page price

**The question.** Whatever order a visitor, two buyers, the 30 second cache, the sync job and the early-bird deadline happen in, does the page ever say sold out while places remain, show a number of places it does not know, or show a price lower than checkout charges without saying so?

| Rule | Promise | Harm if broken |
| --- | --- | --- |
| S1 | The line says "Sold out" only when no active link of the workshop had a place left (`limit - count`) when Stripe was read. A failed or unknown read is never sold out. | A buyer is turned away from a workshop that has places. |
| S2 | The line says "N places left" only for a known read that is less than 30 s old twice over (the page's request and the endpoint's read), and N is the places the active links had left when Stripe was read. Otherwise "Limited places". | The page promises a place that is gone, or claims a number nobody counted. |
| S3 | No price text of the page says less than checkout charges, unless the text says it ends: the headline price, the "until" sentence, the structured data price with `validThrough`, and the tier of the buy link. | A buyer expects 50.00 and pays 65.00. |

## Run it

    npm run formal:availability

It takes about 6 minutes (TLC under 1 minute, the real-code run with the two capacity edits about 3 minutes, six patched copies in parallel). `--quick` skips the six patched copies. It needs Java and TLC through `mise` (`mise use -g java@temurin-25 http:tla2tools`).

It passes only when every line says `ok` (eighteen lines, twelve with `--quick`):

- The model (`formal/availability/Availability.tla`, TLC) passes on the real order, each of six planted bugs (`v1` to `v6` cfg files) breaks exactly the rule named for it, the two capacity edits (`capacity-raised.cfg`, `capacity-lowered.cfg`) pass, and finding F1 still breaks its rule.
- The real code, run over every reachable state of the same actions (`formal/availability/harness.test.ts`), passes S1 S2 S3 also with the capacity raised and lowered, F1 still reproduces, and six patched copies of `src/` (`variants.mjs`) each fail exactly the rule named for them.

A check that never failed proves nothing, so the failures are part of a pass. If a variant stops failing, the check went blind. Do not delete the variant.

## Coverage

| File | What the check reads |
| --- | --- |
| `src/availability/handler.ts` | the cache directive, unknown never cached, the lookup key given to `readPlaces` |
| `src/availability/read.ts` | `placesOf`: places left are the sum of `limit - count` over active links, malformed count makes the read unknown |
| `src/availability/client.ts` | the request time kept as `fetchedAt` (modelled, not run: it needs a browser) |
| `src/availability/parse.ts` | `parsePlaces`: a body that disagrees with itself is unknown |
| `src/lib/availability.ts` | `unknownPlaces`, what the page is built with |
| `src/lib/availability-line.ts` | `availabilityLine`, `staleAt`, `FRESH_MS` |
| `src/lib/price.ts` | `priceAt`, the early tier until the deadline |
| `src/lib/workshop-block.ts` | `workshopBlockView`: headline price, early-bird sentence, `PRICE_NOTE` |
| `src/lib/seo.ts` | `eventJsonLd` price and `validThrough`, `description` |
| `src/stripe/plan.ts`, `desired.ts`, `apply.ts`, `fake.ts` | the shares of the pool, the link limits, `sync`, the fake that stands for Stripe |

`formal/availability/README.md` maps each model action to code by name, lists the bounds, and lists what is not modelled: private lessons, the order of writes inside a sync run (that is `verify-sync-planner`), Stripe internals, `SKEW_MS`, payment methods, locale.

**Last confirmed against commit `ac54c44`.** If `git diff ac54c44 -- src/availability src/lib src/stripe` is not empty, the check may describe old code. Run it. If it passes, compare the diff with the README table. Move the commit forward only once the model and the table describe the code at the new commit.

## When it fails

1. Read the failing model line with the `/statechart` skill, on `Availability.tla` with the failing cfg and `view.mjs`. It gives the shortest path in plain words.
2. Replay that path against the real code. The harness prints the shortest failing path in plain words. If the real code does not fail, the model is wrong: fix `Availability.tla`. If it fails, the code is wrong: fix `src`, never the property.
3. A failure on a `v*` line means the check can no longer see that bug. Fix the check, not the variant.
4. If you change the page on purpose (a new text that shows a price, a new line), change the model, the table in the README, the harness and the variants together, then run all eighteen lines.

## Open findings

A finding is a real fault in the code that the check keeps reporting. Its run line reads `ok finding Fx still reproduces`. If a fix makes it stop, the line fails: update the README and this section, and keep the fixed behaviour as a rule.

| Id | Rule | Status |
| --- | --- | --- |
| F1 | S3 | Open. The meta description (and `og:description`) quotes the early price with no end date. A snippet outlives the build, and after the deadline the same visitor pays the standard price. |

The capacity findings F2a and F2b were fixed by PR 86 (`readPlaces` reads places from the active links, not from the build's capacity). They are now the capacity checks described above.
