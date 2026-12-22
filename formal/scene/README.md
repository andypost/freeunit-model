# The models in the 3D scene

The [3D scene](https://andypost.github.io/freeunit-model/scene/) draws FreeUnit
as clouds and plays scenarios in it. Two of them come from this directory:
"A bug from TLA+" is made from a TLC error trace, and "What is checked" shows
the rows of [MANIFEST.md](../MANIFEST.md) as beads, solid for `closed` and
hollow for every other status.

| File | What it is |
| --- | --- |
| `docs/scene/index.html` | The page. It draws the scene and knows nothing about FreeUnit |
| `docs/scene/scene.json` | The clouds, the links, the insides and the scenarios |
| `docs/scene/checks.json` | The rows of the manifest, made by `manifest2scene.py` |
| `docs/scene/lang/` | The texts. The English text is the key; `index.json` lists the languages |
| `FreeUnitIdle_reap.cfg` | The configuration that gives the trace |
| `FreeUnitIdle_reap_fix.cfg` | The same with freeunit#1013: no error |
| `FreeUnitIdle_reap.trace.txt` | The trace that TLC printed |
| `FreeUnitIdle_reap.map.json` | Which movement and caption each model action gets |
| `trace2scene.py` | Trace and map to a scenario in `scene.json` |
| `manifest2scene.py`, `checks.map.json` | Manifest to `checks.json`, and the place of each row in the scene |

## After an edit of the manifest

```sh
python3 formal/scene/manifest2scene.py
```

The status is copied, never judged here. A new row needs a place in
`checks.map.json`. `tests/test_scene.py` fails until both are done.

## Make the trace again

```sh
cd formal/tla
java -cp "$TLA2TOOLS" tlc2.TLC -workers 1 -config ../scene/FreeUnitIdle_reap.cfg \
    FreeUnitIdle.tla > ../scene/FreeUnitIdle_reap.trace.txt
cd ../..
python3 formal/scene/trace2scene.py formal/scene/FreeUnitIdle_reap.trace.txt \
    formal/scene/FreeUnitIdle_reap.map.json docs/scene/scene.json
```

TLC exits with 12, because the invariant is violated.

## Add another trace

Write a map with one rule for each action of the trace. A step with no rule is
an error, so the scene never skips a transition of the model. The captions are
written by hand: check them against the module. The clouds stand for the
processes of FreeUnit, not for the variables of the model.

## Add an inside

An inside is an entry of `inside` in `scene.json`: its clouds, links, steps and
`sources`. A cloud opens it when its `in` names the entry. A cloud of an inside
can have `in` too, so the scene goes as deep as the data does. The address keeps
the place: `scene/#w1-code-front` opens the main component of the code of a
worker. "For my agent" writes the place, the state of each part and the
`sources` into a prompt.

`st` on a cloud says what is not on master: `PR`, `branch` or `plan`. Without
it the part exists on master.

What we learned on the way is in [LESSONS.md](LESSONS.md).

## Add a language

Copy `docs/scene/lang/ru.json`, translate the values and add the code to
`docs/scene/lang/index.json`. A missing text stays English.
`tests/test_scene.py` checks that no text of `scene.json` and of the page is
missing. The properties of the manifest can be missing: they stay English.
