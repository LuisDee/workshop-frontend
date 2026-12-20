------------------------------- MODULE Fence -------------------------------
(***************************************************************************)
(* Question: can a Worker that holds an older copy of the workshop file    *)
(* undo a hand-run sync?                                                   *)
(*                                                                         *)
(* A small separate model. It shares no definition with SyncPlanner.tla,   *)
(* so no existing cfg is affected. The planner's own races are modelled    *)
(* there; here the account is four fields:                                 *)
(*   lim        the places the account can sell, which the file sets       *)
(*              (file 1 and file 2 differ in capacity, the simplest        *)
(*              thing a visitor can observe)                               *)
(*   gen        the generation stamp on the product                        *)
(*   earlyOpen  the early link is open                                     *)
(*   settled    the settle marker                                          *)
(* Only equality of the stamp with the file is modelled, not the hash.     *)
(* Every write is one atomic step. Every read is a separate step.          *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
    Cap1,           \* capacity in file 1
    Cap2,           \* capacity in file 2
    Check,          \* TRUE (real) | FALSE (fence-no-check): the Worker skips the stamp comparison
    ClockOnly,      \* TRUE (real) | FALSE (fence-old-worker): the Worker may also write a capacity
    StampFirst,     \* TRUE (real) | FALSE (fence-no-stamp-first): the laptop writes the stamp last
    MaxTicks,       \* Worker runs, one at a time
    MaxReads        \* reads one Worker run makes (first read, each re-read, last settle read)

VARIABLES
    lim, gen, earlyOpen, settled,   \* the account
    late,           \* the cut-off has passed
    lw,             \* laptop writes made so far, 0..2. 0 = not started, 2 = finished
    dep,            \* the deploy has landed, so the Worker is bundled with file 2
    ph,             \* Worker run: "idle" | "needRead" | "write" | "ended"
    rfile,          \* the file the current run holds (taken when it starts)
    pend,           \* the write the run planned at its last read
    seen,           \* laptop writes made when the run last read
    rd,             \* reads the run has made
    ticks,          \* runs started
    mism,           \* ghost: the run has read a stamp that differs from its file
    post,           \* the current run started after the laptop finished and the deploy landed
    postDone,       \* ghost: a run that started after both has ended
    gF1,            \* ghost: a run wrote after reading a mismatch
    gF3             \* ghost: the Worker wrote outside the clock-only set

vars == <<lim, gen, earlyOpen, settled, late, lw, dep, ph, rfile, pend, seen, rd,
          ticks, mism, post, postDone, gF1, gF3>>

CapOf(f) == IF f = 1 THEN Cap1 ELSE Cap2

ClockSet == {"closeEarly", "moveToStd", "settle"}

Init ==
    /\ lim = Cap1 /\ gen = 1 /\ earlyOpen = TRUE /\ settled = FALSE
    /\ late = FALSE /\ lw = 0 /\ dep = FALSE
    /\ ph = "idle" /\ rfile = 1 /\ pend = "none" /\ seen = 0 /\ rd = 0 /\ ticks = 0
    /\ mism = FALSE /\ post = FALSE /\ postDone = FALSE /\ gF1 = FALSE /\ gF3 = FALSE

Tick ==
    /\ ~late /\ late' = TRUE
    /\ UNCHANGED <<lim, gen, earlyOpen, settled, lw, dep, ph, rfile, pend, seen, rd,
                   ticks, mism, post, postDone, gF1, gF3>>

(* The laptop run holds file 2. Its first write is the stamp. *)
LaptopStamp == lw = IF StampFirst THEN 0 ELSE 1
LaptopWrite ==
    /\ lw < 2
    /\ lw' = lw + 1
    /\ IF LaptopStamp THEN /\ gen' = 2 /\ UNCHANGED lim
                      ELSE /\ lim' = Cap2 /\ UNCHANGED gen
    /\ UNCHANGED <<earlyOpen, settled, late, dep, ph, rfile, pend, seen, rd, ticks,
                   mism, post, postDone, gF1, gF3>>

(* The deploy follows the sync (preview:deploy). It changes the Worker's file from 1 to 2. *)
Deploy ==
    /\ lw = 2 /\ ~dep /\ dep' = TRUE
    /\ UNCHANGED <<lim, gen, earlyOpen, settled, late, lw, ph, rfile, pend, seen, rd,
                   ticks, mism, post, postDone, gF1, gF3>>

InFlight == ph \in {"needRead", "write"}

(* A run takes the file bundled at that moment and keeps it to its end. *)
Start ==
    /\ ~InFlight /\ ticks < MaxTicks
    /\ ph' = "needRead" /\ ticks' = ticks + 1
    /\ rfile' = IF dep THEN 2 ELSE 1
    /\ rd' = 0 /\ pend' = "none" /\ mism' = FALSE
    /\ post' = (lw = 2 /\ dep)
    /\ UNCHANGED <<lim, gen, earlyOpen, settled, late, lw, dep, seen, postDone, gF1, gF3>>

(* What the Worker plans from what it read. A read is a snapshot: the write lands later. *)
PlanFrom(f) ==
    IF ~ClockOnly /\ lim # CapOf(f) THEN "reconcile"
    ELSE IF late /\ earlyOpen THEN "closeEarly"
    ELSE IF ~earlyOpen /\ ~settled /\ lim # CapOf(f) THEN "moveToStd"
    ELSE IF ~earlyOpen /\ ~settled THEN "settle"
    ELSE "none"

(* Read: the run compares the stamp with its file's generation. A mismatch ends the run with no write. *)
Read ==
    /\ ph = "needRead" /\ rd < MaxReads
    /\ rd' = rd + 1
    /\ seen' = lw
    /\ mism' = (mism \/ gen # rfile)
    /\ IF (Check /\ gen # rfile) \/ PlanFrom(rfile) = "none"
       THEN /\ ph' = "ended" /\ pend' = "none"
            /\ postDone' = (postDone \/ post)
       ELSE /\ ph' = "write" /\ pend' = PlanFrom(rfile)
            /\ UNCHANGED postDone
    /\ UNCHANGED <<lim, gen, earlyOpen, settled, late, lw, dep, rfile, ticks, post, gF1, gF3>>

(* The last read has been made and its write landed: the run ends. *)
EndRun ==
    /\ ph = "needRead" /\ rd = MaxReads
    /\ ph' = "ended" /\ postDone' = (postDone \/ post)
    /\ UNCHANGED <<lim, gen, earlyOpen, settled, late, lw, dep, rfile, pend, seen, rd,
                   ticks, mism, post, gF1, gF3>>

(* Assumption, not a result: the run's write lands at most one laptop write after its read. A run that *)
(* would land after the whole laptop run is cut here (the residual window, see the README).           *)
Abandon ==
    /\ ph = "write" /\ lw > seen + 1
    /\ ph' = "ended" /\ pend' = "none" /\ postDone' = (postDone \/ post)
    /\ UNCHANGED <<lim, gen, earlyOpen, settled, late, lw, dep, rfile, seen, rd, ticks,
                   mism, post, gF1, gF3>>

(* The write lands as planned, whatever the account is now: Stripe has no compare-and-swap. *)
WorkerWrite ==
    /\ ph = "write" /\ lw <= seen + 1
    /\ ph' = "needRead" /\ pend' = "none"
    /\ gF1' = (gF1 \/ mism)
    /\ gF3' = (gF3 \/ pend \notin ClockSet)
    /\ CASE pend = "closeEarly" -> earlyOpen' = FALSE /\ UNCHANGED <<lim, settled>>
         [] pend = "moveToStd"  -> lim' = CapOf(rfile) /\ UNCHANGED <<earlyOpen, settled>>
         [] pend = "reconcile"  -> lim' = CapOf(rfile) /\ UNCHANGED <<earlyOpen, settled>>
         [] pend = "settle"     -> settled' = TRUE /\ UNCHANGED <<lim, earlyOpen>>
    /\ UNCHANGED <<gen, late, lw, dep, rfile, seen, rd, ticks, mism, post, postDone>>

Quiet == lw = 2 /\ dep /\ postDone /\ ~InFlight

Rest == Quiet /\ UNCHANGED vars

Next ==
    \/ Tick \/ LaptopWrite \/ Deploy \/ Start \/ Read \/ EndRun \/ Abandon
    \/ WorkerWrite \/ Rest
    \/ (ticks = MaxTicks /\ ~InFlight /\ UNCHANGED vars)

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ lim \in {Cap1, Cap2} /\ gen \in {1, 2} /\ lw \in 0..2
    /\ ph \in {"idle", "needRead", "write", "ended"}
    /\ rd \in 0..MaxReads /\ ticks \in 0..MaxTicks

(* F1: after a Worker read that sees a mismatch, that run writes nothing more. *)
F1_StopsOnMismatch == ~gF1

(* F2: at quiescence (laptop finished, deploy landed, one Worker run after both has ended), *)
(* the account's limits are those of file 2, so sellable places are at most file 2's capacity. *)
F2_FileTwoWins == Quiet => (lim = Cap2 /\ lim <= Cap2)

(* F3: the Worker never takes an action outside the clock-only set. *)
F3_ClockOnly == ~gF3
=============================================================================
