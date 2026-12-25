------------------------- MODULE FreeUnitIdleClock --------------------------
\* The idle timeout of one application process against the wrapping
\* millisecond clock of an engine, at FreeUnit master 65c54c875:
\* nxt_router_app_port_idle() and nxt_router_adjust_idle_timer() in
\* src/nxt_router.c, nxt_msec_diff() in src/nxt_time.h.  The fix is
\* ea10eff6 (freeunit#1220).
\*
\* The clock is a number modulo Mod (2^32 in C).  "age" is the true time
\* that the process has been idle; the code does not have it.
\*
\*   SignedDiff  TRUE: compare a signed difference of the two times.
\*               FALSE: compare idle_start + idle_timeout with the time,
\*               the code before ea10eff6
\*   ZeroMoved   TRUE: a process that becomes idle at time 0 gets the value
\*               before 0, because 0 marks a spare port
\*
\* Not in the model: nxt_router_app_quit_expire(), which had the same
\* comparison, spare processes, the waiting requests, the timer bias and a
\* start time from the clock of another engine.

EXTENDS Integers

CONSTANTS Mod, Timeout, Late, SignedDiff, ZeroMoved

\* NXT_ROUTER_IDLE_TIMEOUT_MAX keeps a late timer below half of the clock.
ASSUME Timeout + Late < Mod \div 2

VARIABLES
    now,     \* engine->timers.now
    start,   \* port->idle_start
    age,
    timer,   \* ms until the idle timer runs, -1 when it is disabled
    lag,     \* ms that the timer is late
    state    \* "new", "idle", "stopped"

vars == <<now, start, age, timer, lag, state>>

Init ==
    /\ now \in 0..Mod - 1 /\ start = 0 /\ age = 0 /\ timer = -1 /\ lag = 0
    /\ state = "new"

\* nxt_int32_t of a difference.
Diff(a, b) ==
    LET d == (a - b + Mod) % Mod
    IN IF d < Mod \div 2 THEN d ELSE d - Mod

\* What nxt_router_adjust_idle_timer() decides for the idle port with the
\* start time s: the delay to arm, 0 to stop the process, -1 to disable.
Delay(s) ==
    IF SignedDiff
    THEN LET w == Diff(now, s)
             left == Timeout - (IF w > 0 THEN w ELSE 0)
         IN IF left > 0 THEN left ELSE 0
    ELSE LET t == (s + Timeout) % Mod
         IN IF t > now THEN t - now ELSE 0

Run(s) ==
    IF Delay(s) = 0
    THEN state' = "stopped" /\ timer' = -1
    ELSE state' = "idle" /\ timer' = Delay(s)

\* The port becomes idle, and the timer handler runs for it.
BecomeIdle ==
    /\ state = "new"
    /\ start' = IF now = 0 /\ ZeroMoved THEN Mod - 1 ELSE now
    /\ Run(start')
    /\ UNCHANGED <<now, age, lag>>

Tick ==
    /\ state = "idle" /\ (timer = 0 => lag < Late) /\ timer >= 0
    /\ now' = (now + 1) % Mod
    /\ age' = age + 1
    /\ IF timer > 0
       THEN timer' = timer - 1 /\ UNCHANGED lag
       ELSE lag' = lag + 1 /\ UNCHANGED timer
    /\ UNCHANGED <<start, state>>

\* The timer is due, or another event has posted the handler.
Fire ==
    /\ state = "idle" /\ Run(start) /\ lag' = 0
    /\ UNCHANGED <<now, start, age>>

Next == BecomeIdle \/ Tick \/ Fire

Spec == Init /\ [][Next]_vars

\* No process is stopped before its idle time is over.  The value before 0
\* counts 1 ms that did not pass, so 1 ms is allowed.
NotEarly == state = "stopped" => age >= Timeout - 1

\* An idle process has a timer that ends at its deadline, not later.
ArmedRight ==
    state = "idle" => /\ timer >= 0 /\ age + timer - lag <= Timeout + Late

\* 0 in ->idle_start means a spare port and nothing else.
ZeroIsSpare == state # "new" => start # 0

=============================================================================
