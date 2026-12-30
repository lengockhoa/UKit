# Changelog

All notable changes to UKit are documented here.

## 5.3.1 - 2026-12-30

### Fixes
- **omp context warning**: the per-prompt context warning on omp never fired, even at 225k tokens. It read only Claude Code transcripts; it now also reads omp session files (usage and compaction entries).
- **Dangerous command guard**: `mkfs /dev/sdb` (and `mkfs ext4 /dev/sdb`, `sudo mkfs /dev/sdb1`) passed the guard; a `mkfs` with a `/dev/` device is now blocked.
- **Stop gate, one order**: "Fix X and verify the fix", "verify it works" and "verify the fix with the tests" were read as a second order, so a passing check did not close the prompt.
- **Stop gate, file orders**: a clause such as "src/b.js must export c" was dropped as a standing rule, so a verified stop was released with that file not done. A must/should clause that names a file now counts as an order; rules like "only touch src/" still do not.
- **.gitignore from npm**: npm renames the shipped `.gitignore` template to `.npmignore` when it installs the package, so a project without a `.gitignore` got a 4-line file. Install now uses the shipped template.
- **Vietnamese compaction report**: said "trong the shell environment"; now Vietnamese.
- **Dangerous command guard, disk and home wipers**: deleting, shredding, truncating or recursively re-owning the root, a home, a drive root or a block device (`find -delete`, `shred`, `truncate`, recursive `chmod`/`chown`, `rd /s /q`, `del /s /q`, `Remove-Item -Recurse`, also inside `bash -c`, `cmd /c` and `powershell -Command`) passed the guard; it is now blocked. The same commands on a project folder still run.
- **Dangerous command guard, dry runs**: `git clean` with a combined dry-run flag (`-fdn`, `-nfd`) was blocked; it now runs. A real clean stays blocked.
- **JSON output**: a command that prints one JSON document (`curl … | jq .`, `gh api`, `kubectl get -o json`) was compacted into records that mixed fields of different items. It is now kept word for word up to the size cap, with the rest in the saved log.
- **Index helpers from a sub-folder**: `query-index.mjs`, `resolve-context.mjs`, `verify-context.mjs`, `route-task.mjs` and `safe-patch.mjs` run from a sub-folder treated it as a new project (no matches, stray cache files, sibling files refused). They now use the project that holds them.
- **Index search**: a query starting with `--` (for example a Node error text) printed the usage text instead of searching.
- **Codex restore**: `ukit mission restore` after a context reset in the same Codex thread printed only a short "unchanged" line. `ukit mission restore --full` now prints the whole state, and the Codex instructions say to use it after a reset.
- **Escalation text**: a task escalated for its risk was described to the model as escalated for repeated failures.
- **omp README**: said eleven files; UKit installs twelve.

Entries for 1.0.0 through 5.3.0 are archived in `docs/archive/CHANGELOG-*.md` (GitHub repository).
