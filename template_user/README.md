# UKit User Layer (~/.ukit)

This folder is **yours — ukit never overwrites it**. `ukit install` / `ukit update`
seed missing files only (`mergeStrategy: skip`); anything already here is left
untouched, so edits, additions, and deletions are safe.

## Layout

- `storage/config.json` — personal defaults merged **under** the project config
  (`.ukit/storage/config.json`). Project keys win; `version` and `agent` are
  project-managed and stripped from this file at load.
- `playbooks/<id>.md` — personal workflow policies. Frontmatter `id` + `lanes`,
  then the markdown body.
- `storage/memory/` — cross-project memory (`v2/records.json`), written by
  `ukit memory --user`.

## Precedence

Playbooks: built-in < user (`~/.ukit/playbooks/`) < project (`.ukit/playbooks/`).
Config: user defaults < project config (per-key merge).
Memory: project records ++ user records (user wins on id collision).
