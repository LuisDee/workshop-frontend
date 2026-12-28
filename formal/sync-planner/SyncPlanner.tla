------------------------------ MODULE SyncPlanner ------------------------------
(***************************************************************************)
(* Question: whatever state Stripe is in, including a run that died half    *)
(* way, and with up to two runs at once, does sync end with one active      *)
(* price on one active link per tier and never more sellable places than    *)
(* the pool?                                                                *)
(*                                                                          *)
(* Every write to Stripe is one atomic step. Every read is a separate step. *)
(* Stripe has no compare-and-swap, so a write is never refused because the  *)
(* account changed after the run read it.                                   *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
    Cap,
    LinkOrder,      \* "closeFirst" (real) | "openFirst" (V1)
    PriceOrder,     \* "last" (real) | "first" (V2)
    TransferKey,    \* TRUE (real) | FALSE (V3)
    CloseExtras,    \* TRUE (real) | FALSE (V4)
    PinCheck,       \* TRUE (real) | FALSE (V5)
    LowerLimits,
    CloseDeadTier,
    ReObserve,      \* TRUE (real) | FALSE (V8)
    NRuns,          \* 1 or 2 runs that can be in flight at once
    SmallInit,      \* FALSE: every account state in the bounds | TRUE: prices and links of both tiers exist, never above the pool
    Stamp,          \* TRUE (real) | FALSE (race2-no-stamp)
    FinalCheck,     \* TRUE (real) | FALSE (race2-no-final-check)
    StampIdle,      \* TRUE: a run after the cut-off also stamps an early link that is already closed
    MaxCrashes,
    MaxSells

VARIABLES
    prices,
    links,
    keyAccount,     \* "pinned" | "other"
    plan,           \* per run: actions the run still has to apply
    phase,          \* per run: "idle" | "closing" | "running" | "done" | "failed" | "aborted"
    clk,            \* per run: the clock the run holds, TRUE = after the cut-off
    crashes,        \* how many runs have died so far
    sells,
    late,           \* the real clock: TRUE once the cut-off has passed
    stale,          \* per run: a sale landed after the run's last read
    writes,         \* ghost: Stripe writes made so far
    g2a,
    g2b,
    g4

vars == <<prices, links, keyAccount, plan, phase, clk, crashes, sells, late,
          stale, writes, g2a, g2b, g4>>

RunIds == 1..NRuns

Tiers == {"e", "s"}

Min(a, b) == IF a < b THEN a ELSE b
Max(a, b) == IF a > b THEN a ELSE b

RECURSIVE SortedSeq(_)
SortedSeq(S) ==
    IF S = {} THEN <<>>
    ELSE LET m == CHOOSE x \in S : \A y \in S : x <= y
         IN <<m>> \o SortedSeq(S \ {m})

RECURSIVE SumCnt(_)
SumCnt(ls) == IF ls = <<>> THEN 0 ELSE Head(ls).cnt + SumCnt(Tail(ls))

RECURSIVE CommitOf(_)
CommitOf(ls) ==
    IF ls = <<>> THEN 0
    ELSE (IF Head(ls).act THEN Max(Head(ls).lim, Head(ls).cnt) ELSE Head(ls).cnt)
         + CommitOf(Tail(ls))

OpenOf(l) == IF l.act THEN Max(0, l.lim - l.cnt) ELSE 0
Left(ls) == Max(0, Cap - SumCnt(ls))

StdShare(left) == IF left >= 2 THEN 1 ELSE 0

EarlyCap == 0  \* Zero means omitted. Capped configurations override this.
EarlyLinks(ls) == SelectSeq(ls, LAMBDA l : l.t = "e")

ShareOf(t, lateNow, ls) ==
    LET left == Left(ls)
        room == left - StdShare(left)
        early == IF lateNow THEN 0 ELSE IF EarlyCap = 0 THEN room
                 ELSE Min(room, Max(0, EarlyCap - SumCnt(EarlyLinks(ls))))
    IN IF t = "s" THEN left - early ELSE early

WantedSpec(t, lateNow) == t = "s" \/ ~lateNow

(* A run holding the clock c reads the account ls. An early link that carries the stamp makes *)
(* the plan treat the cut-off as passed, whatever the run's own clock says.                    *)
Eff(c, ls) == c \/ (Stamp /\ \E j \in DOMAIN ls : ls[j].ended)

KeptSet(ps, t) ==
    {i \in DOMAIN ps : ps[i].act /\ ps[i].t = t /\ ps[i].amt = "good" /\ ps[i].key}

PriceStepsFor(ps, t, lateNow) ==
    IF WantedSpec(t, lateNow) /\ KeptSet(ps, t) = {}
    THEN <<[k |-> "createPrice", t |-> t,
            transfer |-> TransferKey /\ \E i \in DOMAIN ps : ps[i].t = t /\ ps[i].key]>>
    ELSE <<>>

(* st: the close also writes the stamp, in the same write. *)
DeactSteps(ls, S, st) ==
    LET q == SortedSeq(S)
    IN [i \in 1..Len(q) |-> [k |-> "deactivateLink", l |-> q[i],
                             d |-> 0 - OpenOf(ls[q[i]]), st |-> st]]

LinkStepsFor(ps, ls, t, lateNow) ==
    LET sh == ShareOf(t, lateNow, ls)
        mine == {j \in DOMAIN ls : ls[j].t = t}
        hasKept == KeptSet(ps, t) # {}
        kp == CHOOSE i \in KeptSet(ps, t) : TRUE
        cur == IF hasKept THEN {j \in mine : ls[j].pr = kp} ELSE {}
        sup == mine \ cur
        activeCur == {j \in cur : ls[j].act}
        inactiveCur == cur \ activeCur
        primary == CHOOSE j \in activeCur : \A m \in activeCur : j <= m
        extras == IF activeCur = {} THEN {} ELSE activeCur \ {primary}
        off == CHOOSE j \in inactiveCur : \A m \in inactiveCur : j <= m
        dead == ~WantedSpec(t, lateNow) \/ sh = 0
        stampNow == Stamp /\ t = "e" /\ ~WantedSpec(t, lateNow)
        closeSup == DeactSteps(ls, {j \in sup : ls[j].act}, FALSE)
        closeExt == IF CloseExtras THEN DeactSteps(ls, extras, FALSE) ELSE <<>>
        limitD(j) == IF LowerLimits THEN sh - OpenOf(ls[j]) ELSE 0
        main ==
            IF activeCur # {}
            THEN (IF ls[primary].lim # ls[primary].cnt + sh
                  THEN <<[k |-> "setLimit", l |-> primary, lim |-> ls[primary].cnt + sh,
                          reopen |-> FALSE, d |-> limitD(primary)]>>
                  ELSE <<>>)
            ELSE IF inactiveCur # {}
                 THEN <<[k |-> "setLimit", l |-> off, lim |-> ls[off].cnt + sh,
                         reopen |-> TRUE, d |-> limitD(off)]>>
                 ELSE IF cur = {}
                      THEN <<[k |-> "createLink", t |-> t, lim |-> sh, d |-> sh]>>
                      ELSE <<>>
    IN IF dead
       THEN (IF CloseDeadTier \/ WantedSpec(t, lateNow)
             THEN DeactSteps(ls, {j \in mine : ls[j].act \/ (StampIdle /\ stampNow /\ ~ls[j].ended)},
                             stampNow)
             ELSE <<>>)
       ELSE closeSup \o main \o closeExt

LowerFirst(steps) ==
    IF LinkOrder = "closeFirst"
    THEN SelectSeq(steps, LAMBDA s : s.d < 0) \o SelectSeq(steps, LAMBDA s : s.d >= 0)
    ELSE SelectSeq(steps, LAMBDA s : s.k # "deactivateLink")
         \o SelectSeq(steps, LAMBDA s : s.k = "deactivateLink")

(* The last step: a stamped early link that is closed but still has places open gets its limit *)
(* set to its count, once the standard link has taken its share.                                *)
CleanupSteps(ls) ==
    LET S == {j \in DOMAIN ls : Stamp /\ ls[j].ended /\ ~ls[j].act /\ ls[j].lim > ls[j].cnt}
        q == SortedSeq(S)
    IN [i \in 1..Len(q) |-> [k |-> "setLimit", l |-> q[i], lim |-> ls[q[i]].cnt,
                             reopen |-> FALSE, d |-> 0]]

PlanFor(ps, ls, c) ==
    LET lateNow == Eff(c, ls)
        priceSteps == PriceStepsFor(ps, "e", lateNow) \o PriceStepsFor(ps, "s", lateNow)
        linkSteps == LowerFirst(LinkStepsFor(ps, ls, "e", lateNow)
                                \o LinkStepsFor(ps, ls, "s", lateNow))
        keptAll == {i \in DOMAIN ps : \E t \in Tiers : WantedSpec(t, lateNow) /\ i \in KeptSet(ps, t)}
        stale0 == SortedSeq({i \in DOMAIN ps : ps[i].act} \ keptAll)
        priceClose == [i \in 1..Len(stale0) |-> [k |-> "deactivatePrice", p |-> stale0[i]]]
    IN IF PriceOrder = "last"
       THEN priceSteps \o linkSteps \o priceClose \o CleanupSteps(ls)
       ELSE priceClose \o priceSteps \o linkSteps \o CleanupSteps(ls)

IsLowering(s) == s.k \in {"deactivateLink", "setLimit"} /\ s.d < 0

(* sync() in apply.ts: the steps up to the last one that closes or lowers a link. *)
ClosingSteps(p) ==
    LET idx == {i \in DOMAIN p : IsLowering(p[i])}
    IN IF idx = {} THEN <<>>
       ELSE SubSeq(p, 1, CHOOSE m \in idx : \A i \in idx : m >= i)

Scheduled(p) == IF ReObserve /\ ClosingSteps(p) # <<>> THEN ClosingSteps(p) ELSE p
PhaseOf(p) == IF ReObserve /\ ClosingSteps(p) # <<>> THEN "closing" ELSE "running"

(* A read that finds nothing to do ends the run, when sync re-observes before it ends. *)
PhaseAfterRead(p) == IF FinalCheck /\ p = <<>> THEN "done" ELSE PhaseOf(p)

Converged(lateNow) ==
    /\ \A t \in Tiers :
        LET ap == {i \in DOMAIN prices : prices[i].act /\ prices[i].t = t}
            sh == ShareOf(t, lateNow, links)
            al == {j \in DOMAIN links : links[j].act /\ links[j].t = t}
        IN /\ WantedSpec(t, lateNow) =>
                \E i \in ap : /\ ap = {i}
                              /\ prices[i].amt = "good" /\ prices[i].key
                              /\ IF sh > 0
                                 THEN \E j \in al : /\ al = {j}
                                                    /\ links[j].pr = i
                                                    /\ links[j].lim = links[j].cnt + sh
                                 ELSE al = {}

PriceRecs == [t : Tiers, amt : {"good", "bad"}, act : BOOLEAN, key : BOOLEAN]

KeyOk(s) ==
    \A t \in Tiers : Cardinality({i \in DOMAIN s : s[i].t = t /\ s[i].key}) <= 1

HealthyPrices == <<[t |-> "e", amt |-> "good", act |-> TRUE, key |-> TRUE],
                   [t |-> "s", amt |-> "good", act |-> TRUE, key |-> TRUE]>>

PricesInit ==
    IF SmallInit
    THEN {HealthyPrices}
    ELSE {s \in UNION {[1..n -> PriceRecs] : n \in 0..2} : KeyOk(s)}

CountLimit == {<<0, 1>>, <<0, 2>>, <<1, 1>>, <<1, 2>>}

LinkRecs(ps) ==
    {[t |-> t, pr |-> p, act |-> a, cnt |-> cl[1], lim |-> cl[2], ended |-> FALSE] :
        t \in Tiers, p \in 1..Len(ps), a \in BOOLEAN, cl \in CountLimit}

LinksInit(ps) ==
    IF SmallInit
    THEN {s \in [1..2 -> LinkRecs(ps)] :
            /\ \A j \in DOMAIN s : (s[j].cnt >= s[j].lim) => ~s[j].act
            /\ \A j \in DOMAIN s : s[j].pr = IF s[j].t = "e" THEN 1 ELSE 2
            /\ \A i, j \in DOMAIN s : i # j => s[i].t # s[j].t
            /\ CommitOf(s) <= Cap}
    ELSE {s \in UNION {[1..m -> LinkRecs(ps)] : m \in 0..2} :
            \A j \in DOMAIN s : (s[j].cnt >= s[j].lim) => ~s[j].act}

Init ==
    /\ prices \in PricesInit
    /\ links \in LinksInit(prices)
    /\ \/ keyAccount = "pinned"
       \/ keyAccount = "other" /\ prices = <<>> /\ links = <<>>
    /\ plan = [r \in RunIds |-> <<>>]
    /\ phase = [r \in RunIds |-> "idle"]
    /\ clk = [r \in RunIds |-> FALSE]
    /\ crashes = 0
    /\ sells = 0
    /\ late = FALSE
    /\ stale = [r \in RunIds |-> FALSE]
    /\ writes = 0
    /\ g2a = FALSE
    /\ g2b = FALSE
    /\ g4 = FALSE

(* The run's clock is read once, when it starts, so by its first read it can already be old. *)
ClockChoices == IF late THEN BOOLEAN ELSE {FALSE}

(* run() in cli.ts: take the clock, account pin, then observe() and plan(). *)
Observe(r) ==
    /\ phase[r] = "idle"
    /\ \E c \in ClockChoices :
        /\ clk' = [clk EXCEPT ![r] = c]
        /\ IF PinCheck /\ keyAccount = "other"
           THEN /\ phase' = [phase EXCEPT ![r] = "aborted"]
                /\ plan' = [plan EXCEPT ![r] = <<>>]
           ELSE /\ phase' = [phase EXCEPT ![r] = PhaseAfterRead(PlanFor(prices, links, c))]
                /\ plan' = [plan EXCEPT ![r] = Scheduled(PlanFor(prices, links, c))]
    /\ stale' = [stale EXCEPT ![r] = FALSE]
    /\ UNCHANGED <<prices, links, keyAccount, crashes, sells, late, writes, g2a, g2b, g4>>

Tick ==
    /\ ~late
    /\ late' = TRUE
    /\ UNCHANGED <<prices, links, keyAccount, plan, phase, clk, crashes, sells,
                   stale, writes, g2a, g2b, g4>>

(* sync() in apply.ts: after the closing steps, and after its last write, read the account *)
(* again and plan again. A plan with no steps ends the run.                                 *)
ReadAgain(r) ==
    /\ plan[r] = <<>>
    /\ \/ phase[r] = "closing"
       \/ phase[r] = "running" /\ FinalCheck
    /\ phase' = [phase EXCEPT ![r] = PhaseAfterRead(PlanFor(prices, links, clk[r]))]
    /\ plan' = [plan EXCEPT ![r] = Scheduled(PlanFor(prices, links, clk[r]))]
    /\ stale' = [stale EXCEPT ![r] = FALSE]
    /\ UNCHANGED <<prices, links, keyAccount, clk, crashes, sells, late, writes, g2a, g2b, g4>>

InFlight(r) == phase[r] \in {"running", "closing"}

Sell ==
    /\ \E r \in RunIds : InFlight(r)
    /\ sells < MaxSells
    /\ \E j \in DOMAIN links :
        /\ links[j].act /\ links[j].cnt < links[j].lim
        /\ links' = [links EXCEPT ![j].cnt = @ + 1,
                                  ![j].act = @ /\ links[j].cnt + 1 < links[j].lim]
    /\ sells' = sells + 1
    /\ stale' = [r \in RunIds |-> TRUE]
    /\ UNCHANGED <<prices, keyAccount, plan, phase, clk, crashes, late,
                   writes, g2a, g2b, g4>>

Next0(r) == /\ InFlight(r) /\ plan[r] # <<>>

CreatePrice(r) ==
    /\ Next0(r) /\ Head(plan[r]).k = "createPrice"
    /\ LET t == Head(plan[r]).t IN
       IF ~Head(plan[r]).transfer /\ \E i \in DOMAIN prices : prices[i].t = t /\ prices[i].key
       THEN /\ phase' = [phase EXCEPT ![r] = "failed"]
            /\ plan' = [plan EXCEPT ![r] = <<>>]
            /\ UNCHANGED <<prices, writes>>
       ELSE /\ prices' = [i \in DOMAIN prices |->
                            IF prices[i].t = t THEN [prices[i] EXCEPT !.key = FALSE] ELSE prices[i]]
                         \o <<[t |-> t, amt |-> "good", act |-> TRUE, key |-> TRUE]>>
            /\ writes' = writes + 1
            /\ plan' = [plan EXCEPT ![r] = Tail(@)]
            /\ UNCHANGED phase
    /\ UNCHANGED <<links, keyAccount, clk, crashes, sells, late, stale, g2a, g2b, g4>>

DeactivateLink(r) ==
    /\ Next0(r) /\ Head(plan[r]).k = "deactivateLink"
    /\ links' = [links EXCEPT ![Head(plan[r]).l].act = FALSE,
                              ![Head(plan[r]).l].ended = @ \/ Head(plan[r]).st]
    /\ writes' = writes + 1
    /\ plan' = [plan EXCEPT ![r] = Tail(@)]
    /\ UNCHANGED <<prices, keyAccount, phase, clk, crashes, sells, late, stale, g2a, g2b, g4>>

(* The price a new link sits on: the one on sale that holds the key; if another run has *)
(* archived it, the newest price on sale, or the newest price of the tier.               *)
HolderOf(t) ==
    LET kept == {i \in DOMAIN prices : prices[i].act /\ prices[i].t = t /\ prices[i].key}
        on == {i \in DOMAIN prices : prices[i].act /\ prices[i].t = t}
        any == {i \in DOMAIN prices : prices[i].t = t}
        S == IF kept # {} THEN kept ELSE IF on # {} THEN on ELSE any
    IN CHOOSE i \in S : \A m \in S : i >= m

CreateLink(r) ==
    /\ Next0(r) /\ Head(plan[r]).k = "createLink"
    /\ LET t == Head(plan[r]).t
           nl == [t |-> t, pr |-> HolderOf(t), act |-> TRUE, cnt |-> 0, lim |-> Head(plan[r]).lim,
                  ended |-> FALSE]
       IN /\ links' = Append(links, nl)
          /\ g2a' = (g2a \/ \E j \in DOMAIN links : links[j].act /\ links[j].t = t /\ links[j].pr # nl.pr)
          /\ g4' = (g4 \/ (CommitOf(links') > Cap /\ CommitOf(links') > CommitOf(links)))
    /\ writes' = writes + 1
    /\ plan' = [plan EXCEPT ![r] = Tail(@)]
    /\ UNCHANGED <<prices, keyAccount, phase, clk, crashes, sells, late, stale, g2b>>

SetLimit(r) ==
    /\ Next0(r) /\ Head(plan[r]).k = "setLimit"
    /\ LET s == Head(plan[r])
           old == links[s.l]
           opens == s.reopen /\ ~old.act
           nl == [old EXCEPT !.lim = s.lim, !.act = (old.act \/ s.reopen) /\ old.cnt < s.lim]
       IN /\ links' = [links EXCEPT ![s.l] = nl]
          /\ g2a' = (g2a \/ (opens /\ nl.act /\
                      \E j \in DOMAIN links : j # s.l /\ links[j].act /\ links[j].t = old.t /\ links[j].pr # old.pr))
          /\ g4' = (g4 \/ (CommitOf(links') > Cap /\ CommitOf(links') > CommitOf(links)))
    /\ writes' = writes + 1
    /\ plan' = [plan EXCEPT ![r] = Tail(@)]
    /\ UNCHANGED <<prices, keyAccount, phase, clk, crashes, sells, late, stale, g2b>>

DeactivatePrice(r) ==
    /\ Next0(r) /\ Head(plan[r]).k = "deactivatePrice"
    /\ prices' = [prices EXCEPT ![Head(plan[r]).p].act = FALSE]
    /\ g2b' = (g2b \/ \E j \in DOMAIN links : links[j].act /\ links[j].pr = Head(plan[r]).p)
    /\ writes' = writes + 1
    /\ plan' = [plan EXCEPT ![r] = Tail(@)]
    /\ UNCHANGED <<links, keyAccount, phase, clk, crashes, sells, late, stale, g2a, g4>>

Crash(r) ==
    /\ Next0(r)
    /\ crashes < MaxCrashes
    /\ crashes' = crashes + 1
    /\ phase' = [phase EXCEPT ![r] = "idle"]
    /\ plan' = [plan EXCEPT ![r] = <<>>]
    /\ UNCHANGED <<prices, links, keyAccount, clk, sells, late, stale, writes, g2a, g2b, g4>>

(* Without the final read, a run ends when its plan is empty. *)
Finish(r) ==
    /\ ~FinalCheck
    /\ phase[r] = "running" /\ plan[r] = <<>>
    /\ phase' = [phase EXCEPT ![r] = "done"]
    /\ UNCHANGED <<prices, links, keyAccount, plan, clk, crashes, sells, late, stale,
                   writes, g2a, g2b, g4>>

Rest ==
    /\ \A r \in RunIds : phase[r] \in {"done", "failed", "aborted"}
    /\ UNCHANGED vars

Next ==
    \/ Tick \/ Sell \/ Rest
    \/ \E r \in RunIds :
        \/ Observe(r) \/ ReadAgain(r) \/ Finish(r)
        \/ CreatePrice(r) \/ DeactivateLink(r) \/ CreateLink(r) \/ SetLimit(r) \/ DeactivatePrice(r)
        \/ Crash(r)

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ \A i \in DOMAIN prices : prices[i] \in PriceRecs
    /\ KeyOk(prices)
    /\ \A j \in DOMAIN links : links[j].pr \in DOMAIN prices /\ links[j].ended \in BOOLEAN
    /\ Len(prices) <= 6 /\ Len(links) <= 6

(* Single run: the plan the run made at its end has nothing left to do. *)
P1_Converges ==
    \A r \in RunIds :
        (phase[r] \in {"done", "failed"} /\ ~stale[r]) =>
            (Converged(Eff(clk[r], links)) /\ PlanFor(prices, links, clk[r]) = <<>>)

P6_EarlyLimit ==
    \A r \in RunIds :
        (phase[r] = "done" /\ ~stale[r]) =>
            CommitOf(EarlyLinks(links)) <= Max(EarlyCap, SumCnt(EarlyLinks(links)))

P2a_NoDoubleBuyWindow == ~g2a

P2b_NoStrandedLink == ~g2b

P3_PinnedAccountOnly == keyAccount = "other" => writes = 0

P4_ShareHolds == ~g4

P5_EarlyDeadAfterCutoff ==
    \A r \in RunIds :
        (phase[r] \in {"done", "failed"} /\ clk[r] /\ ~stale[r]) =>
            ~(\E j \in DOMAIN links : links[j].act /\ links[j].t = "e")

(* Quiescence: every run has ended. No sale can be in flight then, because a sale needs a run in flight. *)
Quiet == \A r \in RunIds : phase[r] \in {"done", "failed", "aborted"}

Q1_PoolAtQuiescence == Quiet => CommitOf(links) <= Cap

Q2_NoEarlyOpenAfterLate ==
    (Quiet /\ \E r \in RunIds : phase[r] = "done" /\ clk[r]) => ~(\E j \in DOMAIN links : links[j].act /\ links[j].t = "e")

(* Planning again with the latest clock any run held gives no steps. *)
Q3_PlanEmptyAtQuiescence ==
    (Quiet /\ \A r \in RunIds : phase[r] = "done") =>
        PlanFor(prices, links, \E r \in RunIds : clk[r]) = <<>>
================================================================================
