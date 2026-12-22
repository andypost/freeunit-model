# The models in the 3D scene

The [3D scene](https://andypost.github.io/freeunit-model/scene/) draws FreeUnit
as clouds and plays scenarios in it. Two of them come from this directory:
"A bug from TLA+" is made from a TLC error trace, and "What is checked" shows
the rows of [MANIFEST.md](../MANIFEST.md) as beads, solid for `closed` and
hollow for every other status.

| File | What it is |
| --- | --- |
| `docs/scene/index.html` | The page. It draws the scene and knows nothing about FreeUnit |
| `docs/scene/scene.json` | The core: the clouds, the links, the insides and the scenarios |
| `docs/scene/layers/` | The layers that a viewer turns on; `index.json` lists them |
| `docs/scene/checks.json` | The rows of the manifest, made by `manifest2scene.py` |
| `docs/scene/lang/` | The texts. The English text is the key; `index.json` lists the languages |
| `FreeUnitIdle_reap.cfg` | The configuration that gives the trace |
| `FreeUnitIdle_reap_fix.cfg` | The same with freeunit#1013: no error |
| `FreeUnitIdle_reap.trace.txt` | The trace that TLC printed |
| `FreeUnitIdle_reap.map.json` | Which movement and caption each model action gets |
| `trace2scene.py` | Trace and map to a scenario in `layers/tla.json` |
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
    formal/scene/FreeUnitIdle_reap.map.json docs/scene/layers/tla.json
```

TLC exits with 12, because the invariant is violated.

## Add another trace

Write a map with one rule for each action of the trace. A step with no rule is
an error, so the scene never skips a transition of the model. The captions are
written by hand: check them against the module. The clouds stand for the
processes of FreeUnit, not for the variables of the model.

## The panel

The tabs at the bottom open and fold the panel. "Scenarios", "What is here",
"For my agent" and "Edit" are always there. A layer brings its own: `checks`
adds "Invariants", `tries` adds "What is coming", `fixes` adds "Fixes", `cases` adds
"Examples". Only "Edit" changes the picture.

## Add a layer

The core shows how FreeUnit works. Everything else is a layer, off until the
viewer turns it on. A layer is one file in `docs/scene/layers/`, listed in
`index.json`:

| Key | What it adds |
| --- | --- |
| `name`, `about` | The text of the switch and its hint |
| `scenarios` | Scenarios; the first one plays when the layer is turned on |
| `inside` | Insides, see below |
| `set` | New fields for clouds of the core, by `cloud` or `inside/cloud` |
| `cases` | Examples for the list: name, text, `u` link, `st` state, `play` scenario |
| `checks` | `true` shows the beads of `checks.json` |
| `nodes`, `links` | Clouds beside the core. They are never saved in the viewer's picture |
| `tries` | What is coming, for the list: name, text, `u` link, `st` stage, `go` the cloud, a path of any depth (`w1/code/wasm/host`) |
| `ways` | Kinds of links, see below |
| `fixes`, `tracker` | Fixes of a release as beads: commit, place, text, link; and the issue that tracks the rest |

A link to a place that only a layer has turns that layer on.

## Kinds of links

`ways` in `scene.json`, in a layer or in an inside gives a link its kind:
`{"router>shm": "memory"}`. A link without a kind is a stream of dust.

| Kind | How it looks | What it means |
| --- | --- | --- |
| `memory` | Lanes of blocks | Data in shared memory or in the memory of a module |
| `queue` | Beads | Messages that wait their turn |
| `order` | A thin dashed line | An order, a question or an answer to it |
| `tls` | A braid | Encrypted |
| `file` | Sheets | A file on disk |
| `birth` | A horn | A process that splits off another one |

In a scenario, `turn a>b kind` changes the kind until the scenario ends,
`build id s` lets a cloud gather slowly, `bud id cloud parent` grows a copy out
of its parent at once, and `count id from to s unit` runs a number beside a name.
Use `count` only for a number that was measured, and link to it.

## Add an inside

An inside is an entry of `inside` in `scene.json` or in a layer: its clouds, links, steps and
`sources`. A cloud opens it when its `in` names the entry. A cloud of an inside
can have `in` too, so the scene goes as deep as the data does. The address keeps
the place: `scene/#w1-code-wasm-front+wasm` opens the main component of the code of a
worker with the Wasm layer on. "For my agent" writes the place, the state of each part and the
`sources` into a prompt.

`st` on a cloud says what is not on master: `plan`, `prototype`, `measured`,
`branch` or `PR`. The further it is, the denser the cloud. Without `st` the part
exists on master. `doc` is a link to the documentation, shown on the card.

## Update the release layer

`layers/release.json` holds the fixes that `docs/bug-statistics/` of
freeunit-harness counts for the release: one commit on master is one fix, and
the place follows its component. The texts are written by hand, in neutral
words. Only fixes on master are listed; open pull requests stay in the tracker.

What we learned on the way is in [LESSONS.md](LESSONS.md).

## Add a language

Copy `docs/scene/lang/ru.json`, translate the values and add the code to
`docs/scene/lang/index.json`. A missing text stays English.
`tests/test_scene.py` checks that no text of `scene.json`, of the layers and of the page is
missing. The properties of the manifest can be missing: they stay English.

## Test the touches

```sh
uv run --with playwright==1.63.0 playwright install chromium
uv run --with pytest --with playwright==1.63.0 pytest tests/test_scene_touch.py
```

The tests press like a person: short, slow, shaky, twice, and with a keyboard.
Without Playwright they are skipped; the `scene` job of the CI always runs them.
