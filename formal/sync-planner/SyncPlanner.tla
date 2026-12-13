------------------------------ MODULE SyncPlanner ------------------------------
(***************************************************************************)
(* Question: whatever state Stripe is in, including a run that died half    *)
(* way, does running sync again always end with exactly one active price    *)
(* on one active link, never leave a buyer able to pay both the old and the *)
(* new price at once, and never write when the key belongs to another       *)
(* account than the pinned one?                                             *)
(*                                                                          *)
(* One workshop, product exists, no early bird. Prices and links are        *)
(* sequences, oldest first. A price is a record with its amount (good = the *)
(* file's amount and currency), whether it is active and whether it holds   *)
(* the lookup key. A link names a price by its position and is active or    *)
(* not. A new price or link is appended.                                    *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
    LinkOrder,      \* "closeFirst" (real) | "openFirst" (V1)
    PriceOrder,     \* "last" (real) | "first" (V2)
    TransferKey,    \* TRUE (real) | FALSE (V3)
    CloseExtras,    \* TRUE (real) | FALSE (V4)
    PinCheck,       \* TRUE (real) | FALSE (V5)
    MaxCrashes

VARIABLES
    prices,         \* Seq([amt: {"good","bad"}, act: BOOLEAN, key: BOOLEAN])
    links,          \* Seq([pr: price position, act: BOOLEAN])
    keyAccount,     \* "pinned" | "other"
    plan,           \* actions the running run still has to apply
    phase,          \* "idle" | "running" | "done" | "failed" | "aborted"
    crashes,        \* how many runs have died so far
    writes,         \* ghost: Stripe writes made so far
    g2a,            \* ghost: a write opened a link while another price had one open
    g2b             \* ghost: a write archived a price that an open link uses

vars == <<prices, links, keyAccount, plan, phase, crashes, writes, g2a, g2b>>

RECURSIVE SortedSeq(_)
SortedSeq(S) ==
    IF S = {} THEN <<>>
    ELSE LET m == CHOOSE x \in S : \A y \in S : x <= y
         IN <<m>> \o SortedSeq(S \ {m})

(* Planner: mirrors plan() in plan.ts. *)
PlanFor(ps, ls) ==
    LET n == Len(ps)
        activeP == {i \in 1..n : ps[i].act}
        keptSet == {i \in activeP : ps[i].amt = "good" /\ ps[i].key}
        hasKept == keptSet # {}
        kept == CHOOSE i \in keptSet : TRUE
        holder == \E i \in 1..n : ps[i].key
        target == IF hasKept THEN kept ELSE n + 1
        priceSteps ==
            IF hasKept THEN <<>>
            ELSE <<[k |-> "createPrice", transfer |-> TransferKey /\ holder]>>
        cur == IF hasKept THEN {j \in 1..Len(ls) : ls[j].pr = kept} ELSE {}
        sup == (1..Len(ls)) \ cur
        activeCur == {j \in cur : ls[j].act}
        primary == CHOOSE j \in activeCur : \A m \in activeCur : j <= m
        extras == IF activeCur = {} THEN {} ELSE activeCur \ {primary}
        closeSup == SortedSeq({j \in sup : ls[j].act})
        openStep ==
            IF activeCur = {} /\ cur = {}
            THEN <<[k |-> "createLink", pr |-> target]>>
            ELSE <<>>
        closeExt == IF CloseExtras THEN SortedSeq(extras) ELSE <<>>
        linkSteps ==
            IF LinkOrder = "closeFirst"
            THEN [i \in 1..Len(closeSup) |-> [k |-> "deactivateLink", l |-> closeSup[i]]]
                 \o openStep
                 \o [i \in 1..Len(closeExt) |-> [k |-> "deactivateLink", l |-> closeExt[i]]]
            ELSE openStep
                 \o [i \in 1..Len(closeSup) |-> [k |-> "deactivateLink", l |-> closeSup[i]]]
                 \o [i \in 1..Len(closeExt) |-> [k |-> "deactivateLink", l |-> closeExt[i]]]
        stale == SortedSeq(IF hasKept THEN activeP \ {kept} ELSE activeP)
        priceClose == [i \in 1..Len(stale) |-> [k |-> "deactivatePrice", p |-> stale[i]]]
    IN IF PriceOrder = "last"
       THEN priceSteps \o linkSteps \o priceClose
       ELSE priceClose \o priceSteps \o linkSteps

(* Converged: one active price, the file's, holding the key; one active
   link on it (or a link on it that someone closed, which sync leaves). *)
Converged ==
    \E i \in DOMAIN prices :
        /\ {j \in DOMAIN prices : prices[j].act} = {i}
        /\ prices[i].amt = "good"
        /\ prices[i].key
        /\ LET A == {j \in DOMAIN links : links[j].act}
           IN \/ \E j \in A : A = {j} /\ links[j].pr = i
              \/ A = {} /\ \E j \in DOMAIN links : links[j].pr = i

PriceRecs == [amt : {"good", "bad"}, act : BOOLEAN, key : BOOLEAN]

PricesInit ==
    {s \in UNION {[1..n -> PriceRecs] : n \in 0..2} :
        Cardinality({i \in DOMAIN s : s[i].key}) <= 1}

LinksInit(ps) ==
    UNION {[1..m -> [pr : 1..Len(ps), act : BOOLEAN]] : m \in 0..2}

Init ==
    /\ prices \in PricesInit
    /\ links \in LinksInit(prices)
    /\ keyAccount \in {"pinned", "other"}
    /\ plan = <<>>
    /\ phase = "idle"
    /\ crashes = 0
    /\ writes = 0
    /\ g2a = FALSE
    /\ g2b = FALSE

(* run() in cli.ts: account pin, then observe() and plan(). *)
Observe ==
    /\ phase = "idle"
    /\ IF PinCheck /\ keyAccount = "other"
       THEN /\ phase' = "aborted"
            /\ plan' = <<>>
       ELSE /\ phase' = "running"
            /\ plan' = PlanFor(prices, links)
    /\ UNCHANGED <<prices, links, keyAccount, crashes, writes, g2a, g2b>>

Next0 == /\ phase = "running" /\ plan # <<>>

CreatePrice ==
    /\ Next0 /\ Head(plan).k = "createPrice"
    /\ IF ~Head(plan).transfer /\ \E i \in DOMAIN prices : prices[i].key
       THEN /\ phase' = "failed"
            /\ plan' = <<>>
            /\ UNCHANGED <<prices, writes>>
       ELSE /\ prices' = [i \in DOMAIN prices |-> [prices[i] EXCEPT !.key = FALSE]]
                         \o <<[amt |-> "good", act |-> TRUE, key |-> TRUE]>>
            /\ writes' = writes + 1
            /\ plan' = Tail(plan)
            /\ UNCHANGED phase
    /\ UNCHANGED <<links, keyAccount, crashes, g2a, g2b>>

DeactivateLink ==
    /\ Next0 /\ Head(plan).k = "deactivateLink"
    /\ links' = [links EXCEPT ![Head(plan).l].act = FALSE]
    /\ writes' = writes + 1
    /\ plan' = Tail(plan)
    /\ UNCHANGED <<prices, keyAccount, phase, crashes, g2a, g2b>>

CreateLink ==
    /\ Next0 /\ Head(plan).k = "createLink"
    /\ links' = Append(links, [pr |-> Head(plan).pr, act |-> TRUE])
    /\ g2a' = (g2a \/ \E j \in DOMAIN links : links[j].act /\ links[j].pr # Head(plan).pr)
    /\ writes' = writes + 1
    /\ plan' = Tail(plan)
    /\ UNCHANGED <<prices, keyAccount, phase, crashes, g2b>>

DeactivatePrice ==
    /\ Next0 /\ Head(plan).k = "deactivatePrice"
    /\ prices' = [prices EXCEPT ![Head(plan).p].act = FALSE]
    /\ g2b' = (g2b \/ \E j \in DOMAIN links : links[j].act /\ links[j].pr = Head(plan).p)
    /\ writes' = writes + 1
    /\ plan' = Tail(plan)
    /\ UNCHANGED <<links, keyAccount, phase, crashes, g2a>>

Crash ==
    /\ Next0
    /\ crashes < MaxCrashes
    /\ crashes' = crashes + 1
    /\ phase' = "idle"
    /\ plan' = <<>>
    /\ UNCHANGED <<prices, links, keyAccount, writes, g2a, g2b>>

Finish ==
    /\ phase = "running" /\ plan = <<>>
    /\ phase' = "done"
    /\ UNCHANGED <<prices, links, keyAccount, plan, crashes, writes, g2a, g2b>>

Rest ==
    /\ phase \in {"done", "failed", "aborted"}
    /\ UNCHANGED vars

Next ==
    \/ Observe \/ CreatePrice \/ DeactivateLink \/ CreateLink \/ DeactivatePrice
    \/ Crash \/ Finish \/ Rest

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ \A i \in DOMAIN prices : prices[i] \in PriceRecs
    /\ Cardinality({i \in DOMAIN prices : prices[i].key}) <= 1
    /\ \A j \in DOMAIN links : links[j].pr \in DOMAIN prices
    /\ Len(prices) <= 3 /\ Len(links) <= 3

P1_Converges ==
    phase \in {"done", "failed"} => (Converged /\ PlanFor(prices, links) = <<>>)

P2a_NoDoubleBuyWindow == ~g2a

P2b_NoStrandedLink == ~g2b

P3_PinnedAccountOnly == keyAccount = "other" => writes = 0
================================================================================
