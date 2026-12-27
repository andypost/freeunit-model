---------------------------- MODULE FreeUnitCert ----------------------------
\* The certificate store and the TLS configurations of the router under
\* reconfiguration, at FreeUnit master 65c54c875, with the refused start of
\* 0480a1f9b (nxt_controller_stored_lost): the /certificates and
\* /config handlers of src/nxt_controller.c, the store messages of
\* src/nxt_cert.c, nxt_router_conf_apply(), nxt_router_tls_rpc_handler() and
\* nxt_router_conf_release() (src/nxt_router.c) and
\* nxt_openssl_servername() (src/nxt_openssl.c).  No cryptography: a bundle
\* is a version number on the disk, a TLS configuration is the versions that
\* it read.
\*
\* /js_modules has the same checks on the delete; it is not modeled.
\*
\* Each switch is TRUE for master and FALSE for the system without one rule:
\*   Postpone     a store or delete waits for the reconfiguration
\*   StoredCheck  DELETE also reads the configuration that is on the disk
\*   Unapplied    a bundle that the router did not load is not "unchanged"
\*   ConnRef      a connection holds its configuration
\*   KeepRefused  no DELETE while the refused conf.json is on the disk
\*
\* A restart is in the model only as a start that refuses conf.json: the
\* router runs no configuration and the controller has no parsed copy of the
\* file.  A start that applies the file is not in the model, nor is a restart
\* of the router alone.
\*
\* Not in the model: the script
\* store, a store of main that fails for a bundle, two names in one bundle,
\* SNI names (a configuration is alive or not as a whole).

EXTENDS Naturals, FiniteSets

CONSTANTS
    Certs,      \* bundle names
    Versions,   \* contents of a bundle
    Ops,        \* most requests of the API
    Faults,     \* most failed applies and failed configuration stores
    Conns,      \* client connections
    Restarts,   \* most starts that refuse conf.json
    Postpone, StoredCheck, Unapplied, ConnRef, KeepRefused

VARIABLES
    disk,       \* version of each bundle file, 0 when there is none
    stale,      \* bundles that the router did not load (info->unapplied)
    conf,       \* bundle names of the running configuration
    stored,     \* bundle names of conf.json
    gen,        \* number of the router's current configuration
    loaded,     \* for each configuration, the versions that it read
    alive,      \* configurations whose TLS contexts exist
    job,        \* the reconfiguration that runs
    ack,        \* bundle versions that a 200 promised to serve
    conn,       \* configuration of each connection, 0 when closed
    ops, faults,
    lost,       \* conf.json was refused and is still on the disk
    restarts,   \* refused starts that are left
    missing,    \* the router did not find a bundle that a configuration names
    uaf         \* a handshake used a freed context

vars == <<disk, stale, conf, stored, gen, loaded, alive, job, ack, conn, ops,
          faults, missing, uaf, lost, restarts>>

Gens == 1..(Ops + 1)
NoJob == [kind |-> "none", names |-> {}, todo |-> {},
          read |-> [c \in Certs |-> 0], cert |-> CHOOSE c \in Certs : TRUE]

Init ==
    /\ disk = [c \in Certs |-> 0] /\ stale = {} /\ conf = {} /\ stored = {}
    /\ gen = 1 /\ loaded = [g \in Gens |-> [c \in Certs |-> 0]]
    /\ alive = {1} /\ job = NoJob /\ ack = {}
    /\ conn = [n \in Conns |-> 0]
    /\ ops = Ops /\ faults = Faults /\ missing = FALSE /\ uaf = FALSE
    /\ lost = FALSE /\ restarts = Restarts

Idle == job.kind = "none"

Apply(kind, names, cert) ==
    [kind |-> kind, names |-> names, todo |-> names,
     read |-> [c \in Certs |-> 0], cert |-> cert]

\* PUT /config.  The controller validates the names against its list.
PutConf ==
    /\ Idle /\ ops > 0 /\ ops' = ops - 1
    /\ \E s \in SUBSET {c \in Certs : disk[c] > 0} :
        job' = Apply("conf", s, job.cert)
    /\ UNCHANGED <<disk, stale, conf, stored, gen, loaded, alive, ack, conn,
                   faults, missing, uaf, lost, restarts>>

\* PUT /certificates/c
PutCert ==
    /\ Idle /\ ops > 0 /\ ops' = ops - 1
    /\ \E c \in Certs, v \in Versions :
        IF disk[c] = v /\ c \notin stale
        THEN \* "unchanged": 200 and no store
             /\ ack' = {a \in ack : a[1] # c} \cup {<<c, v>>}
             /\ UNCHANGED <<disk, stale, job>>
        ELSE /\ disk' = [disk EXCEPT ![c] = v]
             /\ stale' = stale \ {c}
             /\ IF c \in conf
                THEN /\ job' = Apply("cert", conf, c)
                     /\ ack' = {a \in ack : a[1] # c}
                ELSE /\ ack' = {a \in ack : a[1] # c} \cup {<<c, v>>}
                     /\ UNCHANGED job
    /\ UNCHANGED <<conf, stored, gen, loaded, alive, conn, faults, missing,
                   uaf, lost, restarts>>

\* DELETE /certificates/c
DeleteCert ==
    /\ (Postpone => Idle) /\ ops > 0 /\ ops' = ops - 1
    /\ \E c \in Certs :
        /\ disk[c] > 0 /\ c \notin conf
        \* Without a parsed copy the controller cannot check conf.json.
        /\ (StoredCheck /\ ~lost) => c \notin stored
        /\ KeepRefused => ~lost
        /\ disk' = [disk EXCEPT ![c] = 0]
        /\ stale' = stale \ {c}
        /\ ack' = {a \in ack : a[1] # c}
    /\ UNCHANGED <<conf, stored, gen, loaded, alive, job, conn, faults,
                   missing, uaf, lost, restarts>>

\* CERT_GET: main opens one bundle for the router.
ReadCert ==
    \E c \in job.todo :
        /\ IF disk[c] = 0
           THEN /\ missing' = TRUE /\ job' = NoJob
           ELSE /\ job' = [job EXCEPT !.todo = @ \ {c},
                                      !.read[c] = disk[c]]
                /\ UNCHANGED missing
        /\ UNCHANGED <<disk, stale, conf, stored, gen, loaded, alive, ack,
                       conn, ops, faults, uaf, lost, restarts>>

InUse(g, cs) == ConnRef /\ \E n \in Conns : cs[n] = g

\* The router takes the new configuration, and the controller stores it.
ApplyDone ==
    /\ ~Idle /\ job.todo = {} /\ gen <= Ops
    /\ gen' = gen + 1
    /\ loaded' = [loaded EXCEPT ![gen + 1] = job.read]
    /\ alive' = {g \in alive : InUse(g, conn)} \cup {gen + 1}
    /\ conf' = job.names
    /\ job' = NoJob
    /\ ack' = IF job.kind = "cert"
              THEN ack \cup {<<job.cert, job.read[job.cert]>>} ELSE ack
    /\ \/ stored' = job.names /\ lost' = FALSE /\ UNCHANGED faults
       \/ /\ faults > 0 /\ faults' = faults - 1
          /\ UNCHANGED <<stored, lost>>
    /\ UNCHANGED <<disk, stale, conn, ops, missing, uaf, restarts>>

\* The router cannot apply it (no memory, a bad bundle): the old one stays.
ApplyFail ==
    /\ ~Idle /\ faults > 0 /\ faults' = faults - 1
    /\ stale' = IF job.kind = "cert" /\ Unapplied
                THEN stale \cup {job.cert} ELSE stale
    /\ job' = NoJob
    /\ UNCHANGED <<disk, conf, stored, gen, loaded, alive, ack, conn, ops,
                   missing, uaf, lost, restarts>>

Accept ==
    /\ \E n \in Conns : conn[n] = 0 /\ conn' = [conn EXCEPT ![n] = gen]
    /\ UNCHANGED <<disk, stale, conf, stored, gen, loaded, alive, job, ack,
                   ops, faults, missing, uaf, lost, restarts>>

\* The SNI callback reads the configuration of the connection.
Handshake ==
    /\ \E n \in Conns : conn[n] # 0 /\ uaf' = (uaf \/ conn[n] \notin alive)
    /\ UNCHANGED <<disk, stale, conf, stored, gen, loaded, alive, job, ack,
                   conn, ops, faults, missing, lost, restarts>>

Close ==
    /\ \E n \in Conns :
        /\ conn[n] # 0 /\ conn' = [conn EXCEPT ![n] = 0]
        /\ alive' = {g \in alive : g = gen \/ InUse(g, conn')}
    /\ UNCHANGED <<disk, stale, conf, stored, gen, loaded, job, ack, ops,
                   faults, missing, uaf, lost, restarts>>

\* unitd starts again and refuses conf.json.
RefusedStart ==
    /\ Idle /\ restarts > 0 /\ restarts' = restarts - 1
    /\ lost' = TRUE /\ conf' = {} /\ stale' = {} /\ ack' = {}
    /\ conn' = [n \in Conns |-> 0] /\ alive' = {gen}
    /\ loaded' = [loaded EXCEPT ![gen] = [c \in Certs |-> 0]]
    /\ UNCHANGED <<disk, stored, gen, job, ops, faults, missing, uaf>>

Next ==
    \/ PutConf \/ PutCert \/ DeleteCert \/ ReadCert \/ ApplyDone \/ ApplyFail
    \/ Accept \/ Handshake \/ Close \/ RefusedStart

Spec == Init /\ [][Next]_vars

\* A reconfiguration finds each bundle that it names.
NoMissingFile == ~missing

\* A restart can load conf.json.
StoredLoadable == \A c \in stored : disk[c] > 0

\* After a 200 the current configuration has the uploaded bundle.
ServesAcked ==
    Idle => \A a \in ack : a[1] \in conf => loaded[gen][a[1]] = a[2]

NoUseAfterFree == ~uaf

\* An old configuration lives only for its connections.
OldFreed == \A g \in alive : g = gen \/ \E n \in Conns : conn[n] = g

=============================================================================
