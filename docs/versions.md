# Versions

A version of the model says which FreeUnit release it describes, so it starts with
the number of that release.

**From when:** after FreeUnit 1.37.4 is out and Model C has been tried. Until then
there are no versions: use `main` and name the commit.

| Name | Meaning |
| --- | --- |
| `1.37.4-model.2` | the second version of the model for FreeUnit 1.37.4 |
| `1.37.4-model.2-game` | a custom variant of that version, here for the game world |
| `master-0ae73b7` | built from a FreeUnit branch, not from a release |

## Rules

- The counter starts at 1 for each FreeUnit release and goes up with each version of
  the model for that release.
- A variant names the version it is made from. Its suffix is one word: lower-case
  letters and digits.
- A model built from a branch has the branch and the short commit **of FreeUnit**. A
  `/` in the branch name becomes `-`. It gets no counter, because the next commit
  replaces it. A variant adds its suffix here too: `master-0ae73b7-game`.
- A Git tag, a GitHub release and an image tag use the same name. `+` is not used in
  names, because an image tag cannot contain it.
- A published version does not change. A fix is the next number.

## Tools that sort or parse versions

- **SemVer** reads `1.37.4-model.2` as a pre-release, so it sorts before `1.37.4`.
  This matters only for a tool that compares the model with FreeUnit itself. Among
  versions of the model the order is right: `model.2` comes before `model.10`.
- **Python** does not accept `1.37.4-model.2` as a package version (PEP 440). In
  `pyproject.toml` and `__version__` write `1.37.4+model.2`, and
  `1.37.4+model.2.game` for a variant. For a branch write `0.0.0+master.0ae73b7`.
  PyPI refuses versions with `+`, so this form is for installs from Git only.
