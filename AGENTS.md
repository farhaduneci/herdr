# Herdr

Public repo of things made for the Herdr app. `CLAUDE.md` is a symlink to this file.

## Layout

- `mods/<name>/`: one gallery entry each. Holds `RECIPE.md`, `preview.png`, `README.md`, `LICENSE`, `NOTICE`, an optional `keys.json`, `tests/`, and the mod itself in `mods/<name>/mods/<name>/`. Never add a `layouts/` folder inside a mod entry: that makes it a layout.
- `layouts/<name>/`: the same shape for a layout, plus `layouts/<name>.json`. Add it with the first layout, along with the `herdr-layout` topic.

The gallery finds entries through the repo topics `herdr-mod` and `herdr-layout`. How to write and share them: `~/.config/herdr-app/AGENTS.md`.

## Rules

- No personal data in code, tests, docs or screenshots. Take screenshots with a made-up project in a separate Herdr: `HC_SESSION=<name> HERDR_APP_HOME=<temp dir> herdr-app`.
- Work based on someone else's keeps their notice, and lists the changes in the entry's `NOTICE`.
- When behavior changes, update that entry's `RECIPE.md` and `README.md`, and `version` in `mod.json`.
- Before a commit: run the entry's tests and `herdr-app check <mod folder>`.
- Small conventional commits. Stage only the paths you touched, then push.
