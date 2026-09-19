# TASK-004 — DOC-106: archive completed PROJECT_IMPORTANT_SPEC.md

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (wave 1)
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-015, FR-017, §10 (PI_SPEC edge case), §11 (docArchiveLinks row)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Move the completed 1,410-line `docs/PROJECT_IMPORTANT_SPEC.md` verbatim to `docs/archive/specs/`, leave a compact accepted-decision record (≤120 lines, not a redirect stub) at the original path, and update every live reference so links resolve.

## Target Files

- `docs/archive/specs/PROJECT_IMPORTANT_SPEC.md` — NEW via `git mv` (byte-verbatim move; verify UTF-8 no-BOM + LF preserved).
- `docs/archive/specs/README.md` — NEW index: one line per archived spec (`PROJECT_IMPORTANT_SPEC.md — accepted 2.5.0 spec for the PROJECT_IMPORTANT.md owner-file contract; live decision record at docs/PROJECT_IMPORTANT_SPEC.md`).
- `docs/archive/README.md` — add `specs/` bullet (TASK-004 owns this file this wave).
- `docs/PROJECT_IMPORTANT_SPEC.md` — REWRITE as compact decision record per SPEC FR-015: status line (`Status: ACCEPTED — implemented in 2.5.0; full spec archived at docs/archive/specs/PROJECT_IMPORTANT_SPEC.md`), decision summary (seed-once `mergeStrategy: skip` ownership, byte-fidelity incl. BOM/CRLF/mode/symlink rules, once-per-context-epoch injection via Claude/omp hooks + AGENTS.md pointer for Codex/OpenCode, ≤6,000-code-point bound, fail-closed secret gate, uninstall sibling-backup), links to implementation (`src/core/projectImportant.js`, `src/core/uninstall.js`, `src/cli/commands/install.js`) and tests (`tests/integration/ownerPreservation.test.js`, `tests/hooks/projectImportantHook.test.js`, `tests/core/uninstall.test.js`). ≤120 lines.
- `src/core/projectImportant.js` — comment at :5 → `docs/archive/specs/PROJECT_IMPORTANT_SPEC.md` path (comment-only edit).
- `src/core/uninstall.js` — comment at :19 → archive path (comment-only).
- `tests/hooks/projectImportantHook.test.js` — comment at :10 → archive path (comment-only).
- `tests/core/uninstall.test.js` — comment at :702 → archive path (comment-only).
- `tests/consistency/docArchiveLinks.test.js` — NEW; cases below.

Explicitly NOT touched: `manifests/documentation.yaml` (registry update batched into TASK-002), `docs/WORKLOG.md` (TASK-001 owns; its historical C20 reference stays — the archive README provides discoverability), `docs/AI_HANDOFF/archive/**`, `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md`.

## Progress

(append milestone entries per RULES.md)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `archive copy exists verbatim and live record is compact` | `docs/archive/specs/PROJECT_IMPORTANT_SPEC.md` exists and contains the original `# Specification: PROJECT_IMPORTANT.md` title + `## 15.` section; live `docs/PROJECT_IMPORTANT_SPEC.md` ≤120 lines | after move+rewrite |
| 2 | happy | `live record links resolve` | every `docs/…`, `src/…`, `tests/…` path mentioned in live record exists | rewritten record on disk |
| 3 | edge — dangling refs | `no src/ or tests/ comment references a missing PROJECT_IMPORTANT_SPEC path` | grep `PROJECT_IMPORTANT_SPEC` over `src/`,`tests/` → each cited path resolves; referencing `docs/PROJECT_IMPORTANT_SPEC.md` resolves to the live record, archive refs resolve to archive | post-edit grep |
| 4 | edge — no stub | `live file is a decision record, not a redirect stub` | contains `ACCEPTED` status AND ≥4 decision bullets AND archive link — fails if the file were emptied to a pointer-only stub | rewritten record |

## Test Files

- `tests/consistency/docArchiveLinks.test.js` — all cases above.

## Verification Commands

```bash
yarn test tests/consistency/docArchiveLinks.test.js
yarn test tests/consistency/docRegistry.test.js tests/hooks/projectImportantHook.test.js tests/core/uninstall.test.js
wc -l docs/PROJECT_IMPORTANT_SPEC.md docs/archive/specs/PROJECT_IMPORTANT_SPEC.md
grep -rn "PROJECT_IMPORTANT_SPEC" src/ tests/ | grep -v archive/specs || true
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] `git log --follow` shows the move (use `git mv`).
- [ ] Every live reference to the spec resolves to an existing path.
- [ ] `docRegistry.test.js` green (TASK-002's registry edit may land before/after — coordinate via INDEX status; the file `docs/PROJECT_IMPORTANT_SPEC.md` exists throughout so ordering is safe either way).
- [ ] No regression in related suites.

## Dependencies

- (none) — DOC-001 done in C24. Same-wave note: TASK-002 owns `manifests/documentation.yaml`; do not edit it.

## Interfaces

- Consumes: `docs/PROJECT_IMPORTANT_SPEC.md` (moved), `docs/archive/README.md` index format (existing `releases/` + `status/` bullets).
- Produces: `docs/archive/specs/` family (consumed by `docArchiveLinks.test.js`, future DOC-203 link validator); compact decision record consumed by future readers + code-comment pointers.

---

## Discussion

(chưa có comment)

---
