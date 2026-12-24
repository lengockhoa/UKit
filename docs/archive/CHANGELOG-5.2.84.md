# CHANGELOG archive — 5.2.84

## 5.2.84 - 2026-12-22

### Temp folder hygiene
- **No temp garbage**: every session gets its own temp folder (`TMPDIR`/`TEMP`), deleted when the session ends on Claude Code and omp. Turn ends and session starts also sweep what killed sessions, UKit, `mktemp`, yarn and vitest left behind. Any other garbage in the temp folder, whichever program left it, goes after a day without use (git repositories after 10 days; other users' files, host and OS folders never). Files a running program uses are kept. Windows, macOS and Linux. Codex has no session-end event: it sweeps with `ukit mission capture|restore` and is told to run the script at the end.
- **Deleting temp garbage is not blocked**: the dangerous-command guard lets `rm -rf` through for named paths inside the temp folder; the folder itself, `/*`, host folders and the project stay refused.
- Script: `node .claude/ukit/runtime/tmp-clean.mjs status | clean [--idle <minutes>] [--any <hours>] | rm <path>...`. Switches: `tmpCleanup.enabled`, `sessionTmpdir`, `idleMinutes`, `anyIdleHours` in `.ukit/storage/config.json`.

### Fixes
- **Long one-line prompts no longer stall the prompt hook**: a 20k-character line (joined log, CSV, base64) took 18 s and could lose routing at the 20 s limit; routing it now takes about 1-4 s. A scan request that names another purpose near the verb (unused files, TODOs, performance) no longer loads the security skill, unless a security word is near it too; "near" means within about 300 characters.
- **Support re-export**: `ukit telemetry export-support` (and the automatic re-projection via rollout/schedule) no longer reaps a just-written empty `records.jsonl` that the manifest still lists — the re-projection now keeps the empty file so manifest and disk stay consistent on a same-dir re-export (`d7a23187`).
- **Backup pruning**: same-run backups are never pruned — the real v3-upgrade regression caught by the cross-platform CI run (backup mtimes made newest-first eviction arbitrary enough to reap a `.bak` created by the run in flight) now has an explicit protect-set for backups created by the run currently in flight (`90180082`).

- **Marker store migration**: on a Mac with many running programs the process list passed 1 MB, could not be read and the migration refused; it is now read in full.
- **Publish guard**: the pushed tag is bound to the exact commit and a draft GitHub Release is refused; an unreachable registry is reported as unknown, not as "version absent".
- **Memory**: recall masks stored secrets on the full text in every lane, before any snippet is cut.
- **Index**: a query that names a compound symbol exactly ranks the file declaring it first.
- **Safe patch**: independent patches on one file started at the same moment in one process take turns; before, the later one could be refused although nothing was wrong. A patch started from inside another one is still refused at once.
- **Owner requirements**: several sessions or processes steering one task at the same moment no longer lose a requirement in practice: a writer that is overtaken tries again up to 10 times (was 3) before it writes regardless.
- **Goals and roles**: approval waits close per session; the quality check stays on the integrated candidate; a slice's delivery scope comes from its own ledger rows.
- **Telemetry**: unchanged support evidence is reused, crash reports are counted, and waits and usage gaps carry an explanation.

### Package
- Four repo-only modules (including the bench comparison tool) are no longer shipped.

### Tests
- A killed test run no longer leaves its temp tree behind: the next run removes trees whose owner process is gone.
- Isolated test homes reuse the installed Rust toolchains; before, `rustup` downloaded a full toolchain (~1.3 GB) into each test home.

### Verification ledger
- An independent audit re-read the 1873 rows closed in the b35-b47 batches: 749 met the closure bar and 1124 were reopened with a precise gap. A full trace run then reopened the rows whose proof needed a tool that is not shipped or a release that had not happened yet. The current count is in `docs/release/v5-trace-summary.md`.
