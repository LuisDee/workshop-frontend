# Availability line and page price: formal check

**Question.** Whatever order a visitor, two buyers, the 30 second cache, the sync job and the early-bird deadline happen in, does the page ever say sold out while places remain, show a number of places it does not know, or show a price lower than checkout charges without saying so?

Leg A is the TLA+ model in this folder. Leg B (`harness.test.ts`, `variants.mjs`, `vitest.config.ts`) runs the same actions over the real code: `FakeStripe` with `sync` and `desiredFrom`, `createAvailabilityHandler` with `readPlaces`, `parsePlaces`, `availabilityLine`, `workshopBlockView`, `priceAt`, `eventJsonLd` and `description`. Run both with `npm run formal:availability`.

## Files

| File | What it is |
| --- | --- |
| `Availability.tla` | The model. One visitor, two buyers, a pool of 3, ticks of 15 s. |
| `real.cfg` | The code as written. Must pass. |
| `v1-...cfg` to `v6-...cfg` | One planted bug each. Each must break exactly the rule named below. |
| `capacity-raised.cfg`, `capacity-lowered.cfg` | The owner edits capacity, the sync job follows. Must pass all three rules. |
| `f1-description.cfg` | The open finding. Must still break the rule named below. |
| `view.mjs` | Plain-English labels for `/statechart`. |

## Properties

| Rule | Meaning |
| --- | --- |
| `S1_SoldOutIsTrue` | The line says "Sold out" only when no active link of the workshop had a place left (`limit - count`) at `readAt`, and `readAt` and `fetchedAt` are within 30 s of now. A failed or unknown read is never sold out. A capacity raised in Stripe shows within that 30 s. |
| `S2_CountIsKnown` | The line says "N places left" only for a known read, with both `fetchedAt` and `readAt` within 30 s of now, and N equal to the places the active links had left at `readAt`. Otherwise it says "Limited places". |
| `S3_PriceNotLower` | A visitor who read the page built at B and presses the buy link at V is never charged more than a price text says, unless the text says it ends. Texts checked: `view.price`, the `view.earlyBird` sentence, JSON-LD `offers.price` with `validThrough`, and the tier of the buy link. A dead early link charges nothing. |

`PRICE_NOTE` ("The checkout shows the final price.") excuses only the plain headline price, which is the standard price and is never lower than a charge. The "until" sentence is a promise held to be true until the deadline, so the note does not excuse it. The meta description is not in S3, because it is finding F1.

## Variants

Each variant cfg lists only `TypeOK` and the one rule. In the real code each patched copy of `src/` must fail the same rule in the harness.

| Id | Rule | Toggle in the model | Patch to the real code |
| --- | --- | --- | --- |
| V1 | S1 | `UnknownIsSoldOut` | `availabilityLine` returns sold out for an unknown read |
| V2 | S1 | `FullLinkIsSoldOut` | `placesOf` returns sold out as soon as one link is at its limit, even when another link has places (the one-link mistake) |
| V3 | S2 | `IgnoreReadAge` | `availabilityLine` no longer checks the age of `readAt` |
| V4 | S2 | `MalformedAsZero` | `placesOf` reads a malformed count as 0 instead of making the read unknown |
| V5 | S3 | `DropValidThrough` | `eventJsonLd` loses `validThrough` |
| V6 | S3 | `FlipQuote` | `priceAt` compares the wrong way round, so the buy control is the standard link before the deadline while the page says "Early-bird price until" |

Dropped: removing `PRICE_NOTE` and the deadline from the early-bird sentence cannot break S3. The sentence and the buy control come from the same build, so the control never charges more than that build's own text. Only a text that outlives its build (JSON-LD, description) can be overtaken. "Unknown responses are cached" does not break S2 either: the line stays "Limited places".

## Action to code mapping

Search for the name.

| Action in `Availability.tla` | Code it mirrors |
| --- | --- |
| `Line` | `availabilityLine` in `src/lib/availability-line.ts`, every check except the two clock-skew guards (`age < 0`, `readAge < -SKEW_MS`), which exact ticks never reach |
| `SyncStep`, `StdShare`, `EarlyShare` | `sync` in `apply.ts`, `shares` in `plan.ts`, `desiredFrom` in `desired.ts` |
| `Quote` | `priceAt` in `price.ts` |
| `Pay`, `OpenSession` | `FakeStripe.sell`; docs/decisions/capacity.md cases A, B and C |
| `FetchFresh` | `createAvailabilityHandler` in `handler.ts`, `readPlaces` and `placesOf` in `read.ts`. Places left are the sum of `limit - count` over active links, taken from Stripe alone; the build's capacity is not an input, so the model has no deployed capacity. A read with nothing open is `known` with `left: 0` or `closed`; both give the line Sold out, and the model treats them as one |
| `FetchCached` | the cache directive `context.cache.set({ maxAge: CACHE_SECONDS })`; the model reuses the answer while younger than 30 s |
| `FetchFails`, `FetchMalformed` | `readPlaces` catch, `context.cache.set(false)`, `parsePlaces` in `parse.ts` |
| `Receive` (the client keeps `places` and `fetchedAt`) | `refresh` in `client.ts` |
| `Build`, `Load` | `workshopBlockView`, `eventJsonLd`, `description`, and `priceAt(...).tier` for the buy control in `index.astro` |
| `ClickLoaded`, `ClickFresh` | the visitor presses the link of the loaded page, or the link of the page deployed now after reading a text elsewhere |
| `EditCapacity` | the owner pipeline: sync, then deploy (docs/decisions/owner-editing.md). `real.cfg` has it off; `capacity-raised.cfg` and `capacity-lowered.cfg` turn it on |
| `Rest` | none; the end state, so TLC does not report a deadlock |

`Sync` is one atomic step. `readPlaces` sums `count` and ignores `active`, so the order of writes inside a run does not change what the page reads. That order is checked by `formal/sync-planner`.

## Bounds

Model: pool of 3, ticks of 15 s so the 30 s freshness and the 30 s cache are both 2 ticks, 6 ticks, deadline at tick 3, two buyers, at most one sync per tick, one extra build, one visitor who clicks once. The pool starts with 0 or 1 sold on each link. `real.cfg` has 479,173 distinct states and runs in about 3 s.

Harness: the same action alphabet, every reachable state breadth first up to 5 ticks. The capacity tests explore each edit in the same way. The cache is emulated as "reuse the answer while younger than `maxAge`". A malformed read is a link whose count is 1.5.

## Not modelled

- Private lessons.
- The order of writes inside one sync run (`formal/sync-planner`).
- Stripe internals: the `active` flag lagging `count` by up to 5 s (capacity.md case B), the race inside a few milliseconds, live mode.
- `SKEW_MS` (5 s) and the two guards that use it (a future `fetchedAt`, a `readAt` more than `SKEW_MS` ahead). A regression that removes either is not caught.
- The 3 s fetch timeout, a response that arrives after a newer request.
- Payment methods, locale and currency formatting. The harness reads amounts from the text with a regular expression.
- Capacity edits in `real.cfg`. They run in `capacity-raised.cfg` and `capacity-lowered.cfg` and in two harness tests.
- A link closed by hand in the Dashboard (the `closed` answer reached through a hand edit).
- A deploy that clears the cache. The model keeps a cached answer for 30 s after a deploy.

## Open findings in the real code

Its run line reads `ok finding F1 still reproduces`. If a fix lands, that line fails and says to update this file.

**F1, meta description, S3.** `description()` in `seo.ts` prints `priceAt(build).amount` with no end date. A page built before the deadline says "$50.00" in the description, `og:description` and `twitter:description`. Search results and share cards keep that text after the deadline. Once the sync job has closed the early link and a later build deploys, a visitor who follows the old text pays 65.00. A stale deployed page still carries the dead early link and charges nothing, so the harm is through the cached snippet. Real code, shortest path: build at 0 s, 45 s pass, the visitor reads the description, a new build is deployed, the visitor presses the buy link and is charged 65.00 against 50.00.

Capacity edits were findings F2a and F2b while `readPlaces` took the capacity of the deployed workshop file. Since PR 86 it sums `limit - count` over the active links, so a raise or a lower in Stripe shows on the next read, and both are now passing checks.

## Run it

`npm run formal:availability` runs everything. `--quick` skips the six patched copies. Raw TLC, from a scratch folder with `Availability.tla` and the cfg files:

```sh
JAVA="$(mise which java --tool java@temurin-25)"
JAR="$(mise where http:tla2tools)/tla2tools.jar"
"$JAVA" -cp "$JAR" tlc2.TLC -workers auto -metadir meta -config real.cfg Availability.tla
```

Read each violated cfg with the `/statechart` skill, using `Availability.tla`, the cfg and `view.mjs`.

## Counterexamples

Shortest paths from `/statechart`, in plain words. Each starts from a state the model picked.

- V1: the page asks for places and the read fails. The line says Sold out with nothing sold.
- V2: the early link is full and the standard link is closed at its one sale, 2 of 3 sold. The endpoint reads Stripe and the line says 3 of 3 sold.
- V3: the endpoint reads at 0 s, the page asks again at 15 s and the cache answers, 30 s later the line still says 3 places left from a read 45 s old.
- V4: Stripe sends a count that is not a number while 1 is sold. The page says 3 places left.
- V5: 45 s pass, the visitor reads the page built at 0 s, a new build deploys, the visitor presses the link on it and is charged 2 units against the 1 the structured data said.
- V6: the visitor reads the page built at 0 s and presses its link at once. The control is the standard link, 65.00, against "Early-bird price 50.00 until ...".
