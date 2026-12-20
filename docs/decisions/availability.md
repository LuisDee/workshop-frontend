# Availability and the few-left threshold

**Decision.** `availability(state, now)` in `src/lib/availability.ts` answers one of six cases: draft,
cancelled, closed, sold-out, few-left and on-sale. Precedence, first match wins:

1. status `draft`, then status `cancelled`.
2. status `past`, or `now` at or after the start instant: sales are closed. The start instant itself is closed.
3. status `sold-out`. The owner wrote it in the content file, so it wins over any places value. "Unknown never says sold out" covers a failed endpoint call, not this status.
4. places unknown: on sale with "limited places". Never a number, never sold out.
5. places known: `left = limit - count`. `left <= 0` is sold out (a count above the limit counts as sold out,
   because the Stripe cap may overshoot). `left <= 10` is few-left with `left`. Otherwise on sale.

**Where 10 comes from.** There is no standard. Ticketing vendors show either an absolute count or a share of
capacity, about 20 percent. This workshop has capacity 55, so 10 is about 18 percent of it. `FEW_LEFT_THRESHOLD` is an
absolute count, so a second workshop with another capacity shows the same count until someone changes it.

**Unknown places.** When the availability endpoint fails, `knownPlaces` returns unknown for anything that is not a
non-negative safe integer count with a positive limit. Unknown is never read as zero left. The cap race in PLAN
says the cap can overshoot by a few sales, and a failed read must not turn buyers away. Task 6.9 may revise this.

## Second language

`LOCALE` in `src/lib/locale.ts` is fixed to `en-US`. For a second language:

- `LOCALE` becomes a parameter taken from the page language. `formatPrice`, `formatWhen` and `formatInstant` take it.
- Each function gets tests per locale. Money grouping and symbol position differ between locales.
- Zone names differ per locale. Short names fall back to `GMT-8` style offsets where the locale has no
  abbreviation, so the tests must not assume an abbreviation.
- Week day and month names, the 12 or 24 hour clock and the range separator change. The page text around them
  ("limited places", "few left") is content and moves to the content files.
