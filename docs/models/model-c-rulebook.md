# Model C - Message Rules of a Git Ref

Model A and Model B are written by hand. Model C is read from the C source of a FreeUnit git ref: which process has a port of which other process, which messages each port accepts, and which sender the gates admit. `compare-refs` reads two refs and shows what changed. It needs no checkout and no build.

```bash
python3 -m unit_model.cli compare-refs 1.37.3 origin/master --src /path/to/freeunit
```

`--src` is a git clone that has both refs. One run takes about two seconds.

## Result

| Part | Meaning |
|---|---|
| `WEAKER` | A sender may do more than before, a second check of the gate is gone, or the new source has something that Model C cannot judge |
| `READ AGAIN` | The code of a handler or a check changed. The rule may be the same, so a person reads it |
| `OTHER` | Messages, handlers and the places that send a message |

Exit code 1 means that `WEAKER` is not empty. 2 means that a ref cannot be read, or that the source no longer has a shape that Model C knows. Otherwise it is 0.

## Moves

A move is a sender, a message and a port of the target.

| Verdict | Meaning |
|---|---|
| `DENY` | No link between the processes, no handler, or the gate refuses the sender |
| `ALLOW` | A gate admits the sender |
| `UNKNOWN` | The handler has a test of its own, and Model C does not read that rule |
| `OPEN` | There is a handler and no sender test was seen. This is not a proof that there is none |

## Read from the source

- Message types: the slots of `nxt_port_handlers_s`, checked against the static assert in `src/nxt_port.h`.
- Processes and links: `src/nxt_process_type.h`, and the keep and send matrices in `src/nxt_process.c`.
- Handler tables of all processes, and the `case` labels of `nxt_unit_process_msg()`.
- The rows of `nxt_router_gates`.
- The calls that send a message.

## Written by hand

These facts are in `src/unit_model/rulebook/hand.json`:

- the parent of each process;
- the owner of three handler tables;
- the processes that each `NXT_ROUTER_SENDER_*` class admits;
- the senders that the gate functions of main and of applications admit.

Each gate function is pinned to a hash of its body. After an edit, its verdicts are `UNKNOWN` and `compare-refs` reports it as `WEAKER`, until someone reads the function and updates the hash.

## Limits

- The rules are static. Model C has no state, so it finds no race and no lost request. Use the TLA+ specifications in `formal/` for these.
- No verdict was compared with a running `unitd`.
- A change in a function that a handler calls is not seen, except in a check of the gate and in a `*_sender_ok()` function.
- Ports that a process gets at run time are not modelled.
- Sends whose message type is not a literal are counted, and `--verbose` lists them.

## Tests

`tests/test_rulebook.py` weakens the source at a pinned FreeUnit commit and expects a report: every restricted gate row opened to any sender, a removed second check, a slot that goes around the gate, and others. The tests need `RULEBOOK_SRC`, the path of a FreeUnit clone with that commit. CI fetches it.
