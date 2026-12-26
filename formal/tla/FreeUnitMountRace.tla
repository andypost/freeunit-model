--------------------------- MODULE FreeUnitMountRace --------------------------
(***************************************************************************)
(* The host refuses a mount namespace, so the mounts of a rootfs are on    *)
(* the host.  At a restart of the application the main process unmounts    *)
(* the mounts of the old prototype (nxt_isolation_unmount_all()) while the *)
(* new prototype mounts at the same directories                            *)
(* (nxt_isolation_prepare_rootfs()).  C: FreeUnit d5ad358b                *)
(* (freeunit#1215), in master 65c54c875.                                   *)
(*                                                                         *)
(* stack[d] is the mounts on destination d, the last one on top.  Each     *)
(* side works in two steps for a destination: it opens the directory, then *)
(* acts on what it opened.                                                 *)
(*   The prototype mounts on the opened directory.  mount() fails with     *)
(*   ENOENT when the mount that holds it was detached meanwhile.           *)
(*   Main detaches the mount that it opened, with all mounts on top of it, *)
(*   as umount2(MNT_DETACH) does.  This is the account of the commit; the  *)
(*   behaviour of the kernel was not tested here.                          *)
(*                                                                         *)
(* Lock: nxt_isolation_lock_rootfs(), a flock() on the rootfs directory,   *)
(* held over all destinations.  LockStart and LockExit are TRUE in the     *)
(* code; FALSE for both is the code before d5ad358b.  Assumption: the      *)
(* lock is always had.  The code waits for it for 50 ms at most and then   *)
(* goes on without it.                                                     *)
(*                                                                         *)
(* One old and one new prototype with the same destinations, no nesting of *)
(* destinations, no other mount failure and no undo path.                  *)
(***************************************************************************)
EXTENDS Naturals, Sequences

CONSTANTS
    Dests,      \* number of mount destinations
    LockStart,  \* the prototype takes the lock
    LockExit    \* main takes the lock

VARIABLES
    stack, owner,
    ppc, pd, pfd,   \* prototype: step, destination, what it opened
    mpc, md, mfd,   \* main: the same
    failed          \* mount() failed with ENOENT

vars == <<stack, owner, ppc, pd, pfd, mpc, md, mfd, failed>>

Init ==
    /\ stack = [d \in 1..Dests |-> <<"old">>]
    /\ owner = "none"
    /\ ppc = "lock" /\ pd = 1 /\ pfd = 0
    /\ mpc = "lock" /\ md = Dests /\ mfd = 0
    /\ failed = FALSE

-----------------------------------------------------------------------------
\* The new prototype mounts, in order.
PLock ==
    /\ ppc = "lock"
    /\ LockStart => owner = "none"
    /\ owner' = IF LockStart THEN "proto" ELSE owner
    /\ ppc' = "open"
    /\ UNCHANGED <<stack, pd, pfd, mpc, md, mfd, failed>>

POpen ==
    /\ ppc = "open"
    /\ pfd' = Len(stack[pd])
    /\ ppc' = "mount"
    /\ UNCHANGED <<stack, owner, pd, mpc, md, mfd, failed>>

PEnd ==
    /\ owner' = IF owner = "proto" THEN "none" ELSE owner
    /\ ppc' = "done"

PMount ==
    /\ ppc = "mount"
    /\ IF pfd > Len(stack[pd])
         THEN /\ failed' = TRUE
              /\ PEnd
              /\ UNCHANGED <<stack, pd>>
         ELSE /\ stack' = [stack EXCEPT ![pd] = Append(@, "new")]
              /\ UNCHANGED failed
              /\ IF pd = Dests
                   THEN PEnd /\ UNCHANGED pd
                   ELSE pd' = pd + 1 /\ ppc' = "open" /\ UNCHANGED owner
    /\ UNCHANGED <<pfd, mpc, md, mfd>>

-----------------------------------------------------------------------------
\* Main unmounts, in reverse order.
MLock ==
    /\ mpc = "lock"
    /\ LockExit => owner = "none"
    /\ owner' = IF LockExit THEN "main" ELSE owner
    /\ mpc' = "open"
    /\ UNCHANGED <<stack, ppc, pd, pfd, md, mfd, failed>>

MOpen ==
    /\ mpc = "open"
    /\ mfd' = Len(stack[md])
    /\ mpc' = "detach"
    /\ UNCHANGED <<stack, owner, ppc, pd, pfd, md, failed>>

MDetach ==
    /\ mpc = "detach"
    /\ stack' = IF mfd > 0 /\ mfd <= Len(stack[md])
                  THEN [stack EXCEPT ![md] = SubSeq(@, 1, mfd - 1)]
                  ELSE stack
    /\ IF md = 1
         THEN /\ mpc' = "done"
              /\ owner' = IF owner = "main" THEN "none" ELSE owner
              /\ UNCHANGED md
         ELSE md' = md - 1 /\ mpc' = "open" /\ UNCHANGED owner
    /\ UNCHANGED <<ppc, pd, pfd, mfd, failed>>

-----------------------------------------------------------------------------
Done == ppc = "done" /\ mpc = "done"

Next ==
    \/ PLock \/ POpen \/ PMount
    \/ MLock \/ MOpen \/ MDetach
    \/ Done /\ UNCHANGED vars

Spec == Init /\ [][Next]_vars

\* The new prototype can always mount.
MountSucceeds == ~failed

\* After both, one mount stays on each destination: the old or the new.
OneStays ==
    Done /\ ~failed => \A d \in 1..Dests : Len(stack[d]) = 1

=============================================================================
