#!/usr/bin/env python3
"""Turn formal/MANIFEST.md into docs/scene/checks.json for the 3D scene.

usage: manifest2scene.py [OUTPUT.json]

The status of a row is copied from the manifest and never judged here.
checks.map.json says at which cloud or link of the scene each row is drawn; a
row with no place, and a place with no row, is an error.
"""

import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

import manifest  # noqa: E402


def main():
    root = HERE.parent.parent
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else (
        root / "docs" / "scene" / "checks.json")
    text = (HERE.parent / "MANIFEST.md").read_text(encoding="utf-8")
    places = json.loads((HERE / "checks.map.json").read_text(encoding="utf-8"))
    rows = manifest.parse_rows(text)

    differ = {r["ID"] for r in rows} ^ set(places)
    if not rows or differ:
        sys.exit("checks.map.json and MANIFEST.md differ: "
                 + (", ".join(sorted(differ)) or "no rows"))

    data = {
        # Rows can be bound to a newer commit than the header; name them all.
        "code": ", ".join(dict.fromkeys(
            [manifest.header_value(text, "C sha")]
            + [r["C sha"].strip("`") for r in rows])),
        "model": manifest.header_value(text, "Model tree"),
        "date": re.search(r"^Date: (\S+)", text, re.M).group(1),
        "rows": [{
            "id": r["ID"],
            "at": places[r["ID"]],
            "status": r["Status"],
            "property": r["Property"],
            "invariant": r["Invariant"].replace("`", ""),
            "code": r["C sha"].strip("`"),
        } for r in rows],
    }
    out.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n",
                   encoding="utf-8")
    print(f"{out.name}: {len(rows)} rows")


if __name__ == "__main__":
    main()
