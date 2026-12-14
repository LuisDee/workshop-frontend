------------------------------ MODULE SyncPlanner ------------------------------
(***************************************************************************)
(* Question: whatever state Stripe is in, including a run that died half    *)
(*                                                                          *)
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
    MaxCrashes,
    MaxSells

VARIABLES
    prices,
    links,
    keyAccount,     \* "pinned" | "other"
    plan,           \* actions the running run still has to apply
    phase,          \* "idle" | "closing" | "running" | "done" | "failed" | "aborted"
    crashes,        \* how many runs have died so far
    sells,
    late,
    plannedLate,
    stale,
    writes,         \* ghost: Stripe writes made so far
    g2a,
    g2b,
    g4

vars == <<prices, links, keyAccount, plan, phase, crashes, sells, late,
          plannedLate, stale, writes, g2a, g2b, g4>>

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

ShareOf(t, lateNow, left) ==
    IF ~lateNow
    THEN (IF t = "s" THEN StdShare(left) ELSE left - StdShare(left))
    ELSE (IF t = "s" THEN left ELSE 0)

WantedSpec(t, lateNow) == t = "s" \/ ~lateNow

KeptSet(ps, t) ==
    {i \in DOMAIN ps : ps[i].act /\ ps[i].t = t /\ ps[i].amt = "good" /\ ps[i].key}

PriceStepsFor(ps, t, lateNow) ==
    IF WantedSpec(t, lateNow) /\ KeptSet(ps, t) = {}
    THEN <<[k |-> "createPrice", t |-> t,
            transfer |-> TransferKey /\ \E i \in DOMAIN ps : ps[i].t = t /\ ps[i].key]>>
    ELSE <<>>

DeactSteps(ls, S) ==
    LET q == SortedSeq(S)
    IN [i \in 1..Len(q) |-> [k |-> "deactivateLink", l |-> q[i], d |-> 0 - OpenOf(ls[q[i]])]]

LinkStepsFor(ps, ls, t, lateNow) ==
    LET left == Left(ls)
        sh == ShareOf(t, lateNow, left)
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
        closeSup == DeactSteps(ls, {j \in sup : ls[j].act})
        closeExt == IF CloseExtras THEN DeactSteps(ls, extras) ELSE <<>>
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
             THEN DeactSteps(ls, {j \in mine : ls[j].act})
             ELSE <<>>)
       ELSE closeSup \o main \o closeExt

LowerFirst(steps) ==
    IF LinkOrder = "closeFirst"
    THEN SelectSeq(steps, LAMBDA s : s.d < 0) \o SelectSeq(steps, LAMBDA s : s.d >= 0)
    ELSE SelectSeq(steps, LAMBDA s : s.k # "deactivateLink")
         \o SelectSeq(steps, LAMBDA s : s.k = "deactivateLink")

PlanFor(ps, ls, lateNow) ==
    LET priceSteps == PriceStepsFor(ps, "e", lateNow) \o PriceStepsFor(ps, "s", lateNow)
        linkSteps == LowerFirst(LinkStepsFor(ps, ls, "e", lateNow)
                                \o LinkStepsFor(ps, ls, "s", lateNow))
        keptAll == {i \in DOMAIN ps : \E t \in Tiers : WantedSpec(t, lateNow) /\ i \in KeptSet(ps, t)}
        stale0 == SortedSeq({i \in DOMAIN ps : ps[i].act} \ keptAll)
        priceClose == [i \in 1..Len(stale0) |-> [k |-> "deactivatePrice", p |-> stale0[i]]]
    IN IF PriceOrder = "last"
       THEN priceSteps \o linkSteps \o priceClose
       ELSE priceClose \o priceSteps \o linkSteps

IsLowering(s) == s.k \in {"deactivateLink", "setLimit"} /\ s.d < 0

(* sync() in apply.ts: the steps up to the last one that closes or lowers a link. *)
ClosingSteps(p) ==
    LET idx == {i \in DOMAIN p : IsLowering(p[i])}
    IN IF idx = {} THEN <<>>
       ELSE SubSeq(p, 1, CHOOSE m \in idx : \A i \in idx : m >= i)

Scheduled(p) == IF ReObserve /\ ClosingSteps(p) # <<>> THEN ClosingSteps(p) ELSE p
PhaseOf(p) == IF ReObserve /\ ClosingSteps(p) # <<>> THEN "closing" ELSE "running"

Converged(lateNow) ==
    /\ \A t \in Tiers :
        LET ap == {i \in DOMAIN prices : prices[i].act /\ prices[i].t = t}
            sh == ShareOf(t, lateNow, Left(links))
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

PricesInit ==
    {s \in UNION {[1..n -> PriceRecs] : n \in 0..2} : KeyOk(s)}

CountLimit == {<<0, 1>>, <<0, 2>>, <<1, 1>>, <<1, 2>>}

LinkRecs(ps) ==
    {[t |-> t, pr |-> p, act |-> a, cnt |-> cl[1], lim |-> cl[2]] :
        t \in Tiers, p \in 1..Len(ps), a \in BOOLEAN, cl \in CountLimit}

LinksInit(ps) ==
    {s \in UNION {[1..m -> LinkRecs(ps)] : m \in 0..2} :
        \A j \in DOMAIN s : (s[j].cnt >= s[j].lim) => ~s[j].act}

Init ==
    /\ prices \in PricesInit
    /\ links \in LinksInit(prices)
    /\ \/ keyAccount = "pinned"
       \/ keyAccount = "other" /\ prices = <<>> /\ links = <<>>
    /\ plan = <<>>
    /\ phase = "idle"
    /\ crashes = 0
    /\ sells = 0
    /\ late = FALSE
    /\ plannedLate = FALSE
    /\ stale = FALSE
    /\ writes = 0
    /\ g2a = FALSE
    /\ g2b = FALSE
    /\ g4 = FALSE

(* run() in cli.ts: account pin, then observe() and plan(). *)
Observe ==
    /\ phase = "idle"
    /\ IF PinCheck /\ keyAccount = "other"
       THEN /\ phase' = "aborted"
            /\ plan' = <<>>
       ELSE /\ phase' = PhaseOf(PlanFor(prices, links, late))
            /\ plan' = Scheduled(PlanFor(prices, links, late))
    /\ plannedLate' = late
    /\ stale' = FALSE
    /\ UNCHANGED <<prices, links, keyAccount, crashes, sells, late, writes, g2a, g2b, g4>>

Tick ==
    /\ ~late
    /\ late' = TRUE
    /\ UNCHANGED <<prices, links, keyAccount, plan, phase, crashes, sells,
                   plannedLate, stale, writes, g2a, g2b, g4>>

(* sync() in apply.ts: after the closing steps, read the account again and plan again. *)
ReObserveStep ==
    /\ phase = "closing" /\ plan = <<>>
    /\ phase' = PhaseOf(PlanFor(prices, links, late))
    /\ plan' = Scheduled(PlanFor(prices, links, late))
    /\ plannedLate' = late
    /\ stale' = FALSE
    /\ UNCHANGED <<prices, links, keyAccount, crashes, sells, late, writes, g2a, g2b, g4>>

Sell ==
    /\ phase \in {"running", "closing"}
    /\ sells < MaxSells
    /\ \E j \in DOMAIN links :
        /\ links[j].act /\ links[j].cnt < links[j].lim
        /\ links' = [links EXCEPT ![j].cnt = @ + 1,
                                  ![j].act = @ /\ links[j].cnt + 1 < links[j].lim]
    /\ sells' = sells + 1
    /\ stale' = TRUE
    /\ UNCHANGED <<prices, keyAccount, plan, phase, crashes, late, plannedLate,
                   writes, g2a, g2b, g4>>

Next0 == /\ phase \in {"running", "closing"} /\ plan # <<>>

CreatePrice ==
    /\ Next0 /\ Head(plan).k = "createPrice"
    /\ LET t == Head(plan).t IN
       IF ~Head(plan).transfer /\ \E i \in DOMAIN prices : prices[i].t = t /\ prices[i].key
       THEN /\ phase' = "failed"
            /\ plan' = <<>>
            /\ UNCHANGED <<prices, writes>>
       ELSE /\ prices' = [i \in DOMAIN prices |->
                            IF prices[i].t = t THEN [prices[i] EXCEPT !.key = FALSE] ELSE prices[i]]
                         \o <<[t |-> t, amt |-> "good", act |-> TRUE, key |-> TRUE]>>
            /\ writes' = writes + 1
            /\ plan' = Tail(plan)
            /\ UNCHANGED phase
    /\ UNCHANGED <<links, keyAccount, crashes, sells, late, plannedLate, stale, g2a, g2b, g4>>

DeactivateLink ==
    /\ Next0 /\ Head(plan).k = "deactivateLink"
    /\ links' = [links EXCEPT ![Head(plan).l].act = FALSE]
    /\ writes' = writes + 1
    /\ plan' = Tail(plan)
    /\ UNCHANGED <<prices, keyAccount, phase, crashes, sells, late, plannedLate, stale, g2a, g2b, g4>>

HolderOf(t) == CHOOSE i \in DOMAIN prices : prices[i].act /\ prices[i].t = t /\ prices[i].key

CreateLink ==
    /\ Next0 /\ Head(plan).k = "createLink"
    /\ LET t == Head(plan).t
           nl == [t |-> t, pr |-> HolderOf(t), act |-> TRUE, cnt |-> 0, lim |-> Head(plan).lim]
       IN /\ links' = Append(links, nl)
          /\ g2a' = (g2a \/ \E j \in DOMAIN links : links[j].act /\ links[j].t = t /\ links[j].pr # nl.pr)
          /\ g4' = (g4 \/ (CommitOf(links') > Cap /\ CommitOf(links') > CommitOf(links)))
    /\ writes' = writes + 1
    /\ plan' = Tail(plan)
    /\ UNCHANGED <<prices, keyAccount, phase, crashes, sells, late, plannedLate, stale, g2b>>

SetLimit ==
    /\ Next0 /\ Head(plan).k = "setLimit"
    /\ LET s == Head(plan)
           old == links[s.l]
           opens == s.reopen /\ ~old.act
           nl == [old EXCEPT !.lim = s.lim, !.act = (old.act \/ s.reopen) /\ old.cnt < s.lim]
       IN /\ links' = [links EXCEPT ![s.l] = nl]
          /\ g2a' = (g2a \/ (opens /\ nl.act /\
                      \E j \in DOMAIN links : j # s.l /\ links[j].act /\ links[j].t = old.t /\ links[j].pr # old.pr))
          /\ g4' = (g4 \/ (CommitOf(links') > Cap /\ CommitOf(links') > CommitOf(links)))
    /\ writes' = writes + 1
    /\ plan' = Tail(plan)
    /\ UNCHANGED <<prices, keyAccount, phase, crashes, sells, late, plannedLate, stale, g2b>>

DeactivatePrice ==
    /\ Next0 /\ Head(plan).k = "deactivatePrice"
    /\ prices' = [prices EXCEPT ![Head(plan).p].act = FALSE]
    /\ g2b' = (g2b \/ \E j \in DOMAIN links : links[j].act /\ links[j].pr = Head(plan).p)
    /\ writes' = writes + 1
    /\ plan' = Tail(plan)
    /\ UNCHANGED <<links, keyAccount, phase, crashes, sells, late, plannedLate, stale, g2a, g4>>

Crash ==
    /\ Next0
    /\ crashes < MaxCrashes
    /\ crashes' = crashes + 1
    /\ phase' = "idle"
    /\ plan' = <<>>
    /\ UNCHANGED <<prices, links, keyAccount, sells, late, plannedLate, stale, writes, g2a, g2b, g4>>

Finish ==
    /\ phase = "running" /\ plan = <<>>
    /\ phase' = "done"
    /\ UNCHANGED <<prices, links, keyAccount, plan, crashes, sells, late, plannedLate, stale, writes, g2a, g2b, g4>>

Rest ==
    /\ phase \in {"done", "failed", "aborted"}
    /\ UNCHANGED vars

Next ==
    \/ Observe \/ ReObserveStep \/ Tick \/ Sell
    \/ CreatePrice \/ DeactivateLink \/ CreateLink \/ SetLimit \/ DeactivatePrice
    \/ Crash \/ Finish \/ Rest

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ \A i \in DOMAIN prices : prices[i] \in PriceRecs
    /\ KeyOk(prices)
    /\ \A j \in DOMAIN links : links[j].pr \in DOMAIN prices
    /\ Len(prices) <= 4 /\ Len(links) <= 4

P1_Converges ==
    (phase \in {"done", "failed"} /\ ~stale) =>
        (Converged(plannedLate) /\ PlanFor(prices, links, plannedLate) = <<>>)

P2a_NoDoubleBuyWindow == ~g2a

P2b_NoStrandedLink == ~g2b

P3_PinnedAccountOnly == keyAccount = "other" => writes = 0

P4_ShareHolds == ~g4

P5_EarlyDeadAfterCutoff ==
    (phase \in {"done", "failed"} /\ plannedLate /\ ~stale) =>
        ~(\E j \in DOMAIN links : links[j].act /\ links[j].t = "e")
================================================================================
