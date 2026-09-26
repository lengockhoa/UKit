# Baseline reconciliation — C56 DR-00a (FR-002, FR-008)

Recorded at write time inside worktree `.worktrees/task-001` (branch
`handoff/task-001`). The `sha` below is `git rev-parse HEAD` at write time; the
consistency test verifies it resolves to a real commit that is an ancestor of
HEAD (a static record cannot equal a moving HEAD — precedent:
`tests/consistency/ponytailEvidence.test.js`).

## Environment

- sha: `ce5d17948f49b046f3cd541b75074a866a0c2c22`
- version: `3.0.12`
- node: `v22.22.1`
- os: `darwin 24.2.0`
- arch: `arm64`
- fs: `apfs (local, journaled — /Volumes/KHOA_EXTENAL, external volume)`

## C55 close-out state

- Cycle C55 (ukit-memory W0 baseline) is archived under
  `docs/AI_HANDOFF/archive/cycle-55/` — 4/4 tasks `done` (all `approved_minor`,
  0 fix rounds).
- Close-out commit pushed: `4c664222` (`handoff: finalize + archive cycle C55`,
  parent of the C56 planning commit `ce5d1794`).
- INDEX is clean: the only C55 row is the archived `TASK-C55` summary row; all
  C56 rows start `ready`.

## Explicit unknowns (FR-008)

- **SMB / network filesystems: untested.** All baseline evidence is on local
  APFS. Locking, atomic-rename, and fsync behavior on SMB/NFS is `unknown` —
  nothing in this cycle claims support there.
- **claude-code / codex live probes: unavailable on this host.** Only `omp`
  runs here; the other two hosts' operation capabilities can reach at most
  `observed` (installed files/docs evidence) in TASK-002 — never `tested`.
- **Windows/Linux hosts: untested.** Baseline is darwin/arm64 only; path,
  locking, and process-spawn behavior on other OSes is `unknown`.
- **unic-decision gateway availability at run time: unknown.** The decision
  client exists (`src/decision/client.js`) but whether the local gateway is
  reachable during any given run is measured, not assumed.
