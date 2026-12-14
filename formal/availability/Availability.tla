------------------------------ MODULE Availability ----------------------------
(***************************************************************************)
(* Question: whatever order a visitor, two buyers, the 30 second cache,    *)
(* the sync job and the early-bird deadline happen in, does the page ever  *)
(* say sold out while places remain, show a number of places it does not   *)
(* know, or show a price lower than checkout charges without saying so?    *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets, TLC

CONSTANTS
    Cap,              \* places in the pool (3)
    Horizon,          \* last tick; a tick is 15 s
    Deadline,         \* the first tick that is no longer early-bird
    Buyers,           \* the people who can pay through a link
    EditCap,          \* "none" | "raise" | "lower": the owner edits capacity
    CheckDescription, \* FALSE (real) | TRUE: F1, the meta description is checked
    UnknownIsSoldOut, \* FALSE (real) | TRUE (V1)
    FullLinkIsSoldOut,\* FALSE (real) | TRUE (V2)
    IgnoreReadAge,    \* FALSE (real) | TRUE (V3)
    MalformedAsZero,  \* FALSE (real) | TRUE (V4)
    DropValidThrough, \* FALSE (real) | TRUE (V5)
    FlipQuote         \* FALSE (real) | TRUE (V6)

VARIABLES
    t,          \* now, in ticks
    sold,       \* [tier -> places sold on that link]: Stripe's completed sessions count
    lim,        \* [tier -> the link's limit]
    act,        \* [tier -> is the link open]
    synced,     \* has the sync job run during this tick
    bs,         \* [buyer -> "none" | "e" | "s" (holds a session) | "done"]
    cdn,        \* the cached answer of the availability endpoint
    read,       \* what the client last fetched
    built,      \* tick of the build that is deployed
    seen,       \* tick of the build whose texts the visitor read, or NoBuild
    click,      \* the visitor's click on the buy control, or NoClick
    capFile,    \* capacity in the workshop file
    capStripe   \* capacity the last sync used

vars == <<t, sold, lim, act, synced, bs, cdn, read, built, seen, click,
          capFile, capStripe>>

Tiers == {"e", "s"}
FRESH == 2     \* FRESH_MS = 30 s
CACHE == 2     \* CACHE_SECONDS = 30
NoBuild == 99

Min(a, b) == IF a < b THEN a ELSE b
Max(a, b) == IF a > b THEN a ELSE b

Price(tier) == IF tier = "e" THEN 1 ELSE 2

Pool(s) == s["e"] + s["s"]

\* open: the places Stripe sold through open links at readAt. shown: the
\* places the endpoint reported.
NoRead == [kind |-> "none", fetchedAt |-> 0, readAt |-> 0,
           open |-> 0, shown |-> 0]
NoCdn == [valid |-> FALSE, readAt |-> 0, open |-> 0, shown |-> 0]
NoClick == [done |-> FALSE, B |-> 0, V |-> 0, fresh |-> FALSE, charge |-> 0]

\* priceAt in src/lib/price.ts
Quote(x) == IF FlipQuote
            THEN (IF x < Deadline THEN "s" ELSE "e")
            ELSE (IF x < Deadline THEN "e" ELSE "s")

\* shares in src/stripe/plan.ts
StdShare(early, r) == IF early THEN (IF r >= 2 THEN 1 ELSE 0) ELSE r
EarlyShare(early, r) == IF early THEN r - StdShare(early, r) ELSE 0

\* The line the client renders: a copy of availabilityLine in
\* src/lib/availability-line.ts
Line(rd, now) ==
    IF rd.kind /= "known"
    THEN (IF UnknownIsSoldOut /\ rd.kind = "unknown"
          THEN [kind |-> "sold-out", n |-> 0]
          ELSE [kind |-> "limited", n |-> 0])
    ELSE IF now - rd.fetchedAt > FRESH
    THEN [kind |-> "limited", n |-> 0]
    ELSE IF ~IgnoreReadAge /\ now - rd.readAt > FRESH
    THEN [kind |-> "limited", n |-> 0]
    ELSE IF rd.shown = 0
    THEN [kind |-> "sold-out", n |-> 0]
    ELSE [kind |-> "left", n |-> rd.shown]

TypeOK ==
    /\ t \in 0..Horizon
    /\ sold \in [Tiers -> 0..(Cap + 1)]
    /\ lim \in [Tiers -> 0..(Cap + 2)]
    /\ act \in [Tiers -> BOOLEAN]
    /\ bs \in [Buyers -> {"none", "e", "s", "done"}]
    /\ read.kind \in {"none", "known", "unknown"}

(* Stripe: the sync job. One atomic step: the order of the writes inside a  *)
(* run is checked by formal/sync-planner.                                    *)
SyncStep ==
    LET r == Max(0, capFile - Pool(sold))
        early == Quote(t) = "e"
        share == [x \in Tiers |-> IF x = "e" THEN EarlyShare(early, r)
                                  ELSE StdShare(early, r)]
    IN /\ lim' = [x \in Tiers |-> IF share[x] > 0 THEN sold[x] + share[x]
                                  ELSE lim[x]]
       /\ act' = [x \in Tiers |-> share[x] > 0]
       /\ capStripe' = capFile

InitShare(x) ==
    LET r == Max(0, Cap - Pool(sold))
    IN IF x = "e" THEN EarlyShare(TRUE, r) ELSE StdShare(TRUE, r)

Init ==
    /\ t = 0
    /\ sold \in [Tiers -> 0..1]
    /\ lim = [x \in Tiers |-> sold[x] + InitShare(x)]
    /\ act = [x \in Tiers |-> InitShare(x) > 0]
    /\ synced = TRUE
    /\ bs = [b \in Buyers |-> "none"]
    /\ cdn = NoCdn
    /\ read = NoRead
    /\ built = 0
    /\ seen = NoBuild
    /\ click = NoClick
    /\ capFile = Cap
    /\ capStripe = Cap

Live == ~click.done

Tick ==
    /\ Live /\ t < Horizon
    /\ t' = t + 1
    /\ synced' = FALSE
    /\ UNCHANGED <<sold, lim, act, bs, cdn, read, built, seen, click,
                   capFile, capStripe>>

Sync ==
    /\ Live /\ ~synced
    /\ SyncStep
    /\ synced' = TRUE
    /\ UNCHANGED <<t, sold, bs, cdn, read, built, seen, click, capFile>>

OpenSession(b, x) ==
    /\ Live /\ bs[b] = "none" /\ act[x]
    /\ bs' = [bs EXCEPT ![b] = x]
    /\ UNCHANGED <<t, sold, lim, act, synced, cdn, read, built, seen, click,
                   capFile, capStripe>>

\* Stripe refuses a paid session on a link that closed first
\* (docs/decisions/capacity.md, cases A and B).
Pay(b) ==
    /\ Live /\ bs[b] \in Tiers
    /\ LET x == bs[b] IN
       IF act[x]
       THEN /\ sold' = [sold EXCEPT ![x] = @ + 1]
            /\ act' = [act EXCEPT ![x] = sold[x] + 1 < lim[x]]
       ELSE UNCHANGED <<sold, act>>
    /\ bs' = [bs EXCEPT ![b] = "done"]
    /\ UNCHANGED <<t, lim, synced, cdn, read, built, seen, click,
                   capFile, capStripe>>

CacheFresh == cdn.valid /\ t - cdn.readAt < CACHE

AnyLinkFull == \E x \in Tiers : sold[x] >= lim[x]

OpenOn(x) == IF act[x] THEN Max(0, lim[x] - sold[x]) ELSE 0

OpenActive == OpenOn("e") + OpenOn("s")

\* readPlaces in src/availability/read.ts, for a read that worked: the
\* places the active links still have. The build's capacity is not an input.
\* A read with no active place is the "known" answer with left 0 or the
\* "closed" answer; both give the line Sold out.
FreshEntry ==
    [valid |-> TRUE, readAt |-> t, open |-> OpenActive,
     shown |-> IF FullLinkIsSoldOut /\ AnyLinkFull THEN 0 ELSE OpenActive]

Receive(entry) ==
    read' = [kind |-> "known", fetchedAt |-> t, readAt |-> entry.readAt,
             open |-> entry.open, shown |-> entry.shown]

Unchanged == UNCHANGED <<t, sold, lim, act, synced, bs, built, seen, click,
                         capFile, capStripe>>

\* handler.ts: a known answer is cached for CACHE_SECONDS
FetchCached ==
    /\ Live /\ CacheFresh
    /\ Receive(cdn)
    /\ UNCHANGED cdn
    /\ Unchanged

FetchFresh ==
    /\ Live /\ ~CacheFresh
    /\ cdn' = FreshEntry
    /\ Receive(FreshEntry)
    /\ Unchanged

\* a failed read is unknown and is never cached (context.cache.set(false))
FetchFails ==
    /\ Live /\ ~CacheFresh
    /\ read' = [NoRead EXCEPT !.kind = "unknown", !.fetchedAt = t]
    /\ UNCHANGED cdn
    /\ Unchanged

\* a count that is not a whole number: unknown in placesOf (V4: read as 0)
FetchMalformed ==
    /\ Live /\ ~CacheFresh
    /\ IF MalformedAsZero
       THEN \E x \in Tiers :
            LET e == [FreshEntry EXCEPT !.shown = OpenActive + (IF act[x] THEN sold[x] ELSE 0)]
            IN /\ cdn' = e /\ Receive(e)
       ELSE /\ read' = [NoRead EXCEPT !.kind = "unknown", !.fetchedAt = t]
            /\ UNCHANGED cdn
    /\ Unchanged

\* The owner pipeline syncs, then deploys (docs/decisions/owner-editing.md).
EditCapacity ==
    /\ Live /\ EditCap /= "none" /\ capFile = Cap
    /\ capFile' = IF EditCap = "raise" THEN Cap + 1 ELSE Cap - 1
    /\ UNCHANGED <<t, sold, lim, act, synced, bs, cdn, read, built, seen,
                   click, capStripe>>

Build ==
    /\ Live /\ built = 0 /\ t > 0 /\ capStripe = capFile
    /\ built' = t
    /\ UNCHANGED <<t, sold, lim, act, synced, bs, cdn, read, seen, click,
                   capFile, capStripe>>

Load ==
    /\ Live /\ seen = NoBuild
    /\ seen' = built
    /\ UNCHANGED <<t, sold, lim, act, synced, bs, cdn, read, built, click,
                   capFile, capStripe>>

\* The buy control is a plain link to the tier priceAt chose at build time.
\* A link that is closed charges nothing. The visit ends here, so the other
\* variables are reset: only the click is left to check.
ClickOn(buildTick, fresh) ==
    LET x == Quote(buildTick) IN
    /\ click' = [done |-> TRUE, B |-> seen, V |-> t, fresh |-> fresh,
                 charge |-> IF act[x] THEN Price(x) ELSE 0]
    /\ t' = 0
    /\ sold' = [y \in Tiers |-> 0]
    /\ lim' = [y \in Tiers |-> 0]
    /\ act' = [y \in Tiers |-> FALSE]
    /\ synced' = FALSE
    /\ bs' = [b \in Buyers |-> "none"]
    /\ cdn' = NoCdn
    /\ read' = NoRead
    /\ built' = 0
    /\ seen' = NoBuild
    /\ capFile' = Cap
    /\ capStripe' = Cap

\* the visitor presses the link on the page they loaded
ClickLoaded ==
    /\ Live /\ seen /= NoBuild
    /\ ClickOn(seen, FALSE)

\* the visitor read a text of that build somewhere else (a search result, a
\* share card) and pressed the link on the page deployed now
ClickFresh ==
    /\ Live /\ seen /= NoBuild
    /\ ClickOn(built, TRUE)

Rest ==
    /\ \/ click.done \/ t = Horizon
    /\ UNCHANGED vars

Next ==
    \/ Tick
    \/ Sync
    \/ \E b \in Buyers, x \in Tiers : OpenSession(b, x)
    \/ \E b \in Buyers : Pay(b)
    \/ FetchCached
    \/ FetchFresh
    \/ FetchFails
    \/ FetchMalformed
    \/ EditCapacity
    \/ Build
    \/ Load
    \/ ClickLoaded
    \/ ClickFresh
    \/ Rest

Spec == Init /\ [][Next]_vars

Perms == Permutations(Buyers)

ShownLine == Line(read, t)

(* S1: the line says Sold out only when no active link had a place left when *)
(* Stripe was read. A failed read is never sold out. The read is at most 30 s *)
(* old, so a capacity raised in Stripe shows within that time.               *)
S1_SoldOutIsTrue ==
    ShownLine.kind = "sold-out" => read.kind = "known" /\ read.open = 0

(* S2: the line gives a number only for a known, fresh read, and the number  *)
(* is the places the active links had left when Stripe was read.             *)
S2_CountIsKnown ==
    ShownLine.kind = "left" =>
        /\ read.kind = "known"
        /\ t - read.fetchedAt <= FRESH
        /\ t - read.readAt <= FRESH
        /\ ShownLine.n = read.open

\* what each text says a visitor pays at most, at tick V
JsonLdClaim(k) ==
    IF Quote(k.B) = "e"
    THEN (IF DropValidThrough THEN Price("e")
          ELSE IF k.V < Deadline THEN Price("e") ELSE 99)
    ELSE Price("s")

\* view.price is the standard price; view.earlyBird says "until" the deadline
PageClaims(k) ==
    {Price("s"), IF k.V < Deadline THEN Price("e") ELSE Price("s")}

DescriptionClaim(k) == Price(Quote(k.B))

Claims(k) ==
    (IF k.fresh THEN {} ELSE PageClaims(k))
    \cup {JsonLdClaim(k)}
    \cup (IF CheckDescription THEN {DescriptionClaim(k)} ELSE {})

(* S3: no text the page puts out says a price lower than checkout charges,   *)
(* unless the text says it ends.                                            *)
S3_PriceNotLower ==
    click.done => \A c \in Claims(click) : c >= click.charge
=============================================================================
