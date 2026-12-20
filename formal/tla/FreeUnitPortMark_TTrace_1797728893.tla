---- MODULE FreeUnitPortMark_TTrace_1797728893 ----
EXTENDS Sequences, TLCExt, FreeUnitPortMark, Toolbox, Naturals, TLC

_expression ==
    LET FreeUnitPortMark_TEExpression == INSTANCE FreeUnitPortMark_TEExpression
    IN FreeUnitPortMark_TEExpression!expression
----

_trace ==
    LET FreeUnitPortMark_TETrace == INSTANCE FreeUnitPortMark_TETrace
    IN FreeUnitPortMark_TETrace!trace
----

_inv ==
    ~(
        TLCGet("level") = Len(_TETrace)
        /\
        resv = ({})
        /\
        fdMsgs = (1)
        /\
        refused = ({<<2, 2>>})
        /\
        ring = (<<[k |-> "mark", id |-> <<2, 1>>], [k |-> "mark", id |-> <<2, 2>>]>>)
        /\
        dropped = ({})
        /\
        accepted = ({<<1, 1>>, <<2, 1>>})
        /\
        delivered = (<<>>)
        /\
        wready = (FALSE)
        /\
        dead = (FALSE)
        /\
        errEng = (FALSE)
        /\
        tooMany = (FALSE)
        /\
        errRan = (FALSE)
        /\
        errPending = (FALSE)
        /\
        sock = (<<<<1, 1>>>>)
        /\
        wh = ([id |-> <<0, 0>>, pc |-> "idle"])
        /\
        rd = ([pc |-> "ring", fs |-> 1, susp |-> <<0, 0>>, da |-> 0, sf |-> 0])
        /\
        lost = ({})
        /\
        sp = (<<[i |-> 1, pc |-> "next"], [i |-> 2, pc |-> "next"]>>)
        /\
        allocFails = (0)
        /\
        pmsgs = (<<[id |-> <<2, 1>>, fd |-> TRUE]>>)
    )
----

_init ==
    /\ pmsgs = _TETrace[1].pmsgs
    /\ tooMany = _TETrace[1].tooMany
    /\ delivered = _TETrace[1].delivered
    /\ errPending = _TETrace[1].errPending
    /\ accepted = _TETrace[1].accepted
    /\ errRan = _TETrace[1].errRan
    /\ resv = _TETrace[1].resv
    /\ dropped = _TETrace[1].dropped
    /\ wready = _TETrace[1].wready
    /\ fdMsgs = _TETrace[1].fdMsgs
    /\ rd = _TETrace[1].rd
    /\ sp = _TETrace[1].sp
    /\ lost = _TETrace[1].lost
    /\ errEng = _TETrace[1].errEng
    /\ dead = _TETrace[1].dead
    /\ sock = _TETrace[1].sock
    /\ wh = _TETrace[1].wh
    /\ ring = _TETrace[1].ring
    /\ refused = _TETrace[1].refused
    /\ allocFails = _TETrace[1].allocFails
----

_next ==
    /\ \E i,j \in DOMAIN _TETrace:
        /\ \/ /\ j = i + 1
              /\ i = TLCGet("level")
        /\ pmsgs  = _TETrace[i].pmsgs
        /\ pmsgs' = _TETrace[j].pmsgs
        /\ tooMany  = _TETrace[i].tooMany
        /\ tooMany' = _TETrace[j].tooMany
        /\ delivered  = _TETrace[i].delivered
        /\ delivered' = _TETrace[j].delivered
        /\ errPending  = _TETrace[i].errPending
        /\ errPending' = _TETrace[j].errPending
        /\ accepted  = _TETrace[i].accepted
        /\ accepted' = _TETrace[j].accepted
        /\ errRan  = _TETrace[i].errRan
        /\ errRan' = _TETrace[j].errRan
        /\ resv  = _TETrace[i].resv
        /\ resv' = _TETrace[j].resv
        /\ dropped  = _TETrace[i].dropped
        /\ dropped' = _TETrace[j].dropped
        /\ wready  = _TETrace[i].wready
        /\ wready' = _TETrace[j].wready
        /\ fdMsgs  = _TETrace[i].fdMsgs
        /\ fdMsgs' = _TETrace[j].fdMsgs
        /\ rd  = _TETrace[i].rd
        /\ rd' = _TETrace[j].rd
        /\ sp  = _TETrace[i].sp
        /\ sp' = _TETrace[j].sp
        /\ lost  = _TETrace[i].lost
        /\ lost' = _TETrace[j].lost
        /\ errEng  = _TETrace[i].errEng
        /\ errEng' = _TETrace[j].errEng
        /\ dead  = _TETrace[i].dead
        /\ dead' = _TETrace[j].dead
        /\ sock  = _TETrace[i].sock
        /\ sock' = _TETrace[j].sock
        /\ wh  = _TETrace[i].wh
        /\ wh' = _TETrace[j].wh
        /\ ring  = _TETrace[i].ring
        /\ ring' = _TETrace[j].ring
        /\ refused  = _TETrace[i].refused
        /\ refused' = _TETrace[j].refused
        /\ allocFails  = _TETrace[i].allocFails
        /\ allocFails' = _TETrace[j].allocFails

\* Uncomment the ASSUME below to write the states of the error trace
\* to the given file in Json format. Note that you can pass any tuple
\* to `JsonSerialize`. For example, a sub-sequence of _TETrace.
    \* ASSUME
    \*     LET J == INSTANCE Json
    \*         IN J!JsonSerialize("FreeUnitPortMark_TTrace_1797728893.json", _TETrace)

=============================================================================

 Note that you can extract this module `FreeUnitPortMark_TEExpression`
  to a dedicated file to reuse `expression` (the module in the 
  dedicated `FreeUnitPortMark_TEExpression.tla` file takes precedence 
  over the module `FreeUnitPortMark_TEExpression` below).

---- MODULE FreeUnitPortMark_TEExpression ----
EXTENDS Sequences, TLCExt, FreeUnitPortMark, Toolbox, Naturals, TLC

expression == 
    [
        \* To hide variables of the `FreeUnitPortMark` spec from the error trace,
        \* remove the variables below.  The trace will be written in the order
        \* of the fields of this record.
        pmsgs |-> pmsgs
        ,tooMany |-> tooMany
        ,delivered |-> delivered
        ,errPending |-> errPending
        ,accepted |-> accepted
        ,errRan |-> errRan
        ,resv |-> resv
        ,dropped |-> dropped
        ,wready |-> wready
        ,fdMsgs |-> fdMsgs
        ,rd |-> rd
        ,sp |-> sp
        ,lost |-> lost
        ,errEng |-> errEng
        ,dead |-> dead
        ,sock |-> sock
        ,wh |-> wh
        ,ring |-> ring
        ,refused |-> refused
        ,allocFails |-> allocFails
        
        \* Put additional constant-, state-, and action-level expressions here:
        \* ,_stateNumber |-> _TEPosition
        \* ,_pmsgsUnchanged |-> pmsgs = pmsgs'
        
        \* Format the `pmsgs` variable as Json value.
        \* ,_pmsgsJson |->
        \*     LET J == INSTANCE Json
        \*     IN J!ToJson(pmsgs)
        
        \* Lastly, you may build expressions over arbitrary sets of states by
        \* leveraging the _TETrace operator.  For example, this is how to
        \* count the number of times a spec variable changed up to the current
        \* state in the trace.
        \* ,_pmsgsModCount |->
        \*     LET F[s \in DOMAIN _TETrace] ==
        \*         IF s = 1 THEN 0
        \*         ELSE IF _TETrace[s].pmsgs # _TETrace[s-1].pmsgs
        \*             THEN 1 + F[s-1] ELSE F[s-1]
        \*     IN F[_TEPosition - 1]
    ]

=============================================================================



Parsing and semantic processing can take forever if the trace below is long.
 In this case, it is advised to uncomment the module below to deserialize the
 trace from a generated binary file.

\*
\*---- MODULE FreeUnitPortMark_TETrace ----
\*EXTENDS IOUtils, FreeUnitPortMark, TLC
\*
\*trace == IODeserialize("FreeUnitPortMark_TTrace_1797728893.bin", TRUE)
\*
\*=============================================================================
\*

---- MODULE FreeUnitPortMark_TETrace ----
EXTENDS FreeUnitPortMark, TLC

trace == 
    <<
    ([resv |-> {},fdMsgs |-> 0,refused |-> {},ring |-> <<>>,dropped |-> {},accepted |-> {},delivered |-> <<>>,wready |-> TRUE,dead |-> FALSE,errEng |-> FALSE,tooMany |-> FALSE,errRan |-> FALSE,errPending |-> FALSE,sock |-> <<>>,wh |-> [id |-> <<0, 0>>, pc |-> "idle"],rd |-> [pc |-> "ring", fs |-> 0, susp |-> <<0, 0>>, da |-> 0, sf |-> 0],lost |-> {},sp |-> <<[i |-> 0, pc |-> "next"], [i |-> 0, pc |-> "next"]>>,allocFails |-> 0,pmsgs |-> <<>>]),
    ([resv |-> {},fdMsgs |-> 0,refused |-> {},ring |-> <<>>,dropped |-> {},accepted |-> {},delivered |-> <<>>,wready |-> TRUE,dead |-> FALSE,errEng |-> FALSE,tooMany |-> FALSE,errRan |-> FALSE,errPending |-> FALSE,sock |-> <<>>,wh |-> [id |-> <<0, 0>>, pc |-> "idle"],rd |-> [pc |-> "ring", fs |-> 0, susp |-> <<0, 0>>, da |-> 0, sf |-> 0],lost |-> {},sp |-> <<[i |-> 1, pc |-> "mark"], [i |-> 0, pc |-> "next"]>>,allocFails |-> 0,pmsgs |-> <<>>]),
    ([resv |-> {},fdMsgs |-> 0,refused |-> {},ring |-> <<>>,dropped |-> {},accepted |-> {},delivered |-> <<>>,wready |-> TRUE,dead |-> FALSE,errEng |-> FALSE,tooMany |-> FALSE,errRan |-> FALSE,errPending |-> FALSE,sock |-> <<>>,wh |-> [id |-> <<0, 0>>, pc |-> "idle"],rd |-> [pc |-> "ring", fs |-> 0, susp |-> <<0, 0>>, da |-> 0, sf |-> 0],lost |-> {},sp |-> <<[i |-> 1, pc |-> "mark"], [i |-> 1, pc |-> "mark"]>>,allocFails |-> 0,pmsgs |-> <<>>]),
    ([resv |-> {},fdMsgs |-> 0,refused |-> {},ring |-> <<[k |-> "mark", id |-> <<1, 1>>]>>,dropped |-> {},accepted |-> {},delivered |-> <<>>,wready |-> TRUE,dead |-> FALSE,errEng |-> FALSE,tooMany |-> FALSE,errRan |-> FALSE,errPending |-> FALSE,sock |-> <<>>,wh |-> [id |-> <<0, 0>>, pc |-> "idle"],rd |-> [pc |-> "ring", fs |-> 0, susp |-> <<0, 0>>, da |-> 0, sf |-> 0],lost |-> {},sp |-> <<[i |-> 1, pc |-> "chk"], [i |-> 1, pc |-> "mark"]>>,allocFails |-> 0,pmsgs |-> <<>>]),
    ([resv |-> {},fdMsgs |-> 0,refused |-> {},ring |-> <<[k |-> "mark", id |-> <<1, 1>>]>>,dropped |-> {},accepted |-> {},delivered |-> <<>>,wready |-> TRUE,dead |-> FALSE,errEng |-> FALSE,tooMany |-> FALSE,errRan |-> FALSE,errPending |-> FALSE,sock |-> <<>>,wh |-> [id |-> <<0, 0>>, pc |-> "idle"],rd |-> [pc |-> "ring", fs |-> 0, susp |-> <<0, 0>>, da |-> 0, sf |-> 0],lost |-> {},sp |-> <<[i |-> 1, pc |-> "inline"], [i |-> 1, pc |-> "mark"]>>,allocFails |-> 0,pmsgs |-> <<>>]),
    ([resv |-> {},fdMsgs |-> 0,refused |-> {},ring |-> <<[k |-> "mark", id |-> <<1, 1>>], [k |-> "mark", id |-> <<2, 1>>]>>,dropped |-> {},accepted |-> {},delivered |-> <<>>,wready |-> TRUE,dead |-> FALSE,errEng |-> FALSE,tooMany |-> FALSE,errRan |-> FALSE,errPending |-> FALSE,sock |-> <<>>,wh |-> [id |-> <<0, 0>>, pc |-> "idle"],rd |-> [pc |-> "ring", fs |-> 0, susp |-> <<0, 0>>, da |-> 0, sf |-> 0],lost |-> {},sp |-> <<[i |-> 1, pc |-> "inline"], [i |-> 1, pc |-> "chk"]>>,allocFails |-> 0,pmsgs |-> <<>>]),
    ([resv |-> {},fdMsgs |-> 0,refused |-> {},ring |-> <<[k |-> "mark", id |-> <<1, 1>>], [k |-> "mark", id |-> <<2, 1>>]>>,dropped |-> {},accepted |-> {},delivered |-> <<>>,wready |-> TRUE,dead |-> FALSE,errEng |-> FALSE,tooMany |-> FALSE,errRan |-> FALSE,errPending |-> FALSE,sock |-> <<>>,wh |-> [id |-> <<0, 0>>, pc |-> "idle"],rd |-> [pc |-> "ring", fs |-> 0, susp |-> <<0, 0>>, da |-> 0, sf |-> 0],lost |-> {},sp |-> <<[i |-> 1, pc |-> "inline"], [i |-> 1, pc |-> "inline"]>>,allocFails |-> 0,pmsgs |-> <<>>]),
    ([resv |-> {},fdMsgs |-> 0,refused |-> {},ring |-> <<[k |-> "mark", id |-> <<1, 1>>], [k |-> "mark", id |-> <<2, 1>>]>>,dropped |-> {},accepted |-> {<<1, 1>>},delivered |-> <<>>,wready |-> TRUE,dead |-> FALSE,errEng |-> FALSE,tooMany |-> FALSE,errRan |-> FALSE,errPending |-> FALSE,sock |-> <<<<1, 1>>>>,wh |-> [id |-> <<0, 0>>, pc |-> "idle"],rd |-> [pc |-> "ring", fs |-> 0, susp |-> <<0, 0>>, da |-> 0, sf |-> 0],lost |-> {},sp |-> <<[i |-> 1, pc |-> "next"], [i |-> 1, pc |-> "inline"]>>,allocFails |-> 0,pmsgs |-> <<>>]),
    ([resv |-> {},fdMsgs |-> 0,refused |-> {},ring |-> <<[k |-> "mark", id |-> <<2, 1>>]>>,dropped |-> {},accepted |-> {<<1, 1>>},delivered |-> <<>>,wready |-> TRUE,dead |-> FALSE,errEng |-> FALSE,tooMany |-> FALSE,errRan |-> FALSE,errPending |-> FALSE,sock |-> <<<<1, 1>>>>,wh |-> [id |-> <<0, 0>>, pc |-> "idle"],rd |-> [pc |-> "ring", fs |-> 1, susp |-> <<0, 0>>, da |-> 0, sf |-> 0],lost |-> {},sp |-> <<[i |-> 1, pc |-> "next"], [i |-> 1, pc |-> "inline"]>>,allocFails |-> 0,pmsgs |-> <<>>]),
    ([resv |-> {},fdMsgs |-> 0,refused |-> {},ring |-> <<[k |-> "mark", id |-> <<2, 1>>]>>,dropped |-> {},accepted |-> {<<1, 1>>},delivered |-> <<>>,wready |-> FALSE,dead |-> FALSE,errEng |-> FALSE,tooMany |-> FALSE,errRan |-> FALSE,errPending |-> FALSE,sock |-> <<<<1, 1>>>>,wh |-> [id |-> <<0, 0>>, pc |-> "idle"],rd |-> [pc |-> "ring", fs |-> 1, susp |-> <<0, 0>>, da |-> 0, sf |-> 0],lost |-> {},sp |-> <<[i |-> 1, pc |-> "next"], [i |-> 1, pc |-> "again"]>>,allocFails |-> 0,pmsgs |-> <<>>]),
    ([resv |-> {},fdMsgs |-> 1,refused |-> {},ring |-> <<[k |-> "mark", id |-> <<2, 1>>]>>,dropped |-> {},accepted |-> {<<1, 1>>, <<2, 1>>},delivered |-> <<>>,wready |-> FALSE,dead |-> FALSE,errEng |-> FALSE,tooMany |-> FALSE,errRan |-> FALSE,errPending |-> FALSE,sock |-> <<<<1, 1>>>>,wh |-> [id |-> <<0, 0>>, pc |-> "idle"],rd |-> [pc |-> "ring", fs |-> 1, susp |-> <<0, 0>>, da |-> 0, sf |-> 0],lost |-> {},sp |-> <<[i |-> 1, pc |-> "next"], [i |-> 1, pc |-> "next"]>>,allocFails |-> 0,pmsgs |-> <<[id |-> <<2, 1>>, fd |-> TRUE]>>]),
    ([resv |-> {},fdMsgs |-> 1,refused |-> {},ring |-> <<[k |-> "mark", id |-> <<2, 1>>]>>,dropped |-> {},accepted |-> {<<1, 1>>, <<2, 1>>},delivered |-> <<>>,wready |-> FALSE,dead |-> FALSE,errEng |-> FALSE,tooMany |-> FALSE,errRan |-> FALSE,errPending |-> FALSE,sock |-> <<<<1, 1>>>>,wh |-> [id |-> <<0, 0>>, pc |-> "idle"],rd |-> [pc |-> "ring", fs |-> 1, susp |-> <<0, 0>>, da |-> 0, sf |-> 0],lost |-> {},sp |-> <<[i |-> 1, pc |-> "next"], [i |-> 2, pc |-> "mark"]>>,allocFails |-> 0,pmsgs |-> <<[id |-> <<2, 1>>, fd |-> TRUE]>>]),
    ([resv |-> {},fdMsgs |-> 1,refused |-> {},ring |-> <<[k |-> "mark", id |-> <<2, 1>>], [k |-> "mark", id |-> <<2, 2>>]>>,dropped |-> {},accepted |-> {<<1, 1>>, <<2, 1>>},delivered |-> <<>>,wready |-> FALSE,dead |-> FALSE,errEng |-> FALSE,tooMany |-> FALSE,errRan |-> FALSE,errPending |-> FALSE,sock |-> <<<<1, 1>>>>,wh |-> [id |-> <<0, 0>>, pc |-> "idle"],rd |-> [pc |-> "ring", fs |-> 1, susp |-> <<0, 0>>, da |-> 0, sf |-> 0],lost |-> {},sp |-> <<[i |-> 1, pc |-> "next"], [i |-> 2, pc |-> "chk"]>>,allocFails |-> 0,pmsgs |-> <<[id |-> <<2, 1>>, fd |-> TRUE]>>]),
    ([resv |-> {},fdMsgs |-> 1,refused |-> {<<2, 2>>},ring |-> <<[k |-> "mark", id |-> <<2, 1>>], [k |-> "mark", id |-> <<2, 2>>]>>,dropped |-> {},accepted |-> {<<1, 1>>, <<2, 1>>},delivered |-> <<>>,wready |-> FALSE,dead |-> FALSE,errEng |-> FALSE,tooMany |-> FALSE,errRan |-> FALSE,errPending |-> FALSE,sock |-> <<<<1, 1>>>>,wh |-> [id |-> <<0, 0>>, pc |-> "idle"],rd |-> [pc |-> "ring", fs |-> 1, susp |-> <<0, 0>>, da |-> 0, sf |-> 0],lost |-> {},sp |-> <<[i |-> 1, pc |-> "next"], [i |-> 2, pc |-> "next"]>>,allocFails |-> 0,pmsgs |-> <<[id |-> <<2, 1>>, fd |-> TRUE]>>])
    >>
----


=============================================================================

---- CONFIG FreeUnitPortMark_TTrace_1797728893 ----
CONSTANTS
    Plan <- PlanFFQ
    RingCap = 2
    SockCap = 1
    MaxFd = 1
    MaxAllocFail = 0
    PeerCanDie = FALSE
    PrepareFirst = FALSE
    ReaderFix = "base"
    MaxSuspFail = 0

INVARIANT
    _inv

CHECK_DEADLOCK
    \* CHECK_DEADLOCK off because of PROPERTY or INVARIANT above.
    FALSE

INIT
    _init

NEXT
    _next

CONSTANT
    _TETrace <- _trace

ALIAS
    _expression
=============================================================================
\* Generated on Sun Dec 20 01:08:14 UTC 2026