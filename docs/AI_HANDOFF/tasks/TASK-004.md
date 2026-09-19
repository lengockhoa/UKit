# TASK-004 — DOC-106: archive completed PROJECT_IMPORTANT_SPEC.md

- Status: `approved`
- Size: `S`
- Owner: `-`
- Reviewer: `claude-opus (unic-smart)`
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

## Executor Report

- EXECUTOR_MODEL: claude-sonnet (unic-code — feature-implementer agent binding; deployment ID not introspectable in this harness)
- RESULT: PASS
- Milestone commit: `be7cfb0` (worktree only, not pushed)

### TDD RED (before implementation)

`vitest run tests/consistency/docArchiveLinks.test.js` — 4 failed / 1 passed:

```
FAIL tests/consistency/docArchiveLinks.test.js > archive copy exists verbatim and live record is compact
AssertionError: docs/archive/specs/PROJECT_IMPORTANT_SPEC.md must exist
FAIL ... > live record links resolve   (referenced path missing: docs/archive/specs/PROJECT_IMPORTANT_SPEC.md)
FAIL ... > live file is a decision record, not a redirect stub   (expect 'ACCEPTED' — file was the 1,410-line spec)
FAIL ... > archive indexes are present   (docs/archive/specs/README.md must exist)
Test Files 1 failed (1) | Tests 4 failed | 1 passed (5)
```

### GREEN (after implementation)

```
Test Files 1 passed (1) | Tests 5 passed (5)   — tests/consistency/docArchiveLinks.test.js
```

### Verification Commands

Note: worktree has no node_modules; `yarn test …` fails with `vitest: command not found` (exit 127). Equivalent run as `../../node_modules/.bin/vitest --root $PWD run …`.

1. `vitest run tests/consistency/docArchiveLinks.test.js` → `Test Files 1 passed (1) | Tests 5 passed (5)` — PASS
2. `vitest run tests/consistency/docRegistry.test.js tests/hooks/projectImportantHook.test.js tests/core/uninstall.test.js` → `Test Files 1 failed | 2 passed (3) | Tests 1 failed | 78 passed (79)`. The single failure is environmental (gitignored mirrors/runtime absent in the worktree), unrelated to DOC-106:
   ```
   + "entry path 'CLAUDE.md' does not exist on disk",
   + "entry path 'AGENTS.md' does not exist on disk",
   + "entry path 'docs/WORKLOG_ARCHIVE.md' does not exist on disk",
   + "entry path '.codex/README.md' does not exist on disk",
   + "entry path '.omp/' does not exist on disk",
   + "entry path '.ukit/README.md' does not exist on disk",
   ```
   `docs/PROJECT_IMPORTANT_SPEC.md` exists throughout, so the registry row for it resolves; remaining entries are `.ukit/`/`.codex/`/`.omp/` mirrors per the known worktree limitation.
3. `wc -l docs/PROJECT_IMPORTANT_SPEC.md docs/archive/specs/PROJECT_IMPORTANT_SPEC.md` →
   ```
        44 docs/PROJECT_IMPORTANT_SPEC.md
      1410 docs/archive/specs/PROJECT_IMPORTANT_SPEC.md
   ```
4. `grep -rn "PROJECT_IMPORTANT_SPEC" src/ tests/ | grep -v archive/specs` → only hits inside `tests/consistency/docArchiveLinks.test.js` itself (the live-record path, which resolves). No stale references.

### Acceptance criteria

- [x] All §Test Cases PASS (5/5 in docArchiveLinks.test.js).
- [x] `git log --follow` shows the move: `be7cfb0 DOC-106 …` ← `3eb224d handoff: plan — Implement PROJECT_IMPORTANT.md feature …` (via `git mv`).
- [x] Every live reference resolves; comments in `src/core/projectImportant.js`, `src/core/uninstall.js`, `tests/hooks/projectImportantHook.test.js`, `tests/core/uninstall.test.js` now point at `docs/archive/specs/PROJECT_IMPORTANT_SPEC.md`.
- [x] `docRegistry.test.js`: no DOC-106-related failures (only pre-existing worktree mirror gaps above).
- [x] No regression: `projectImportantHook.test.js` (10) + `uninstall.test.js` (57) + `docArchiveLinks.test.js` (5) = 72/72 green.
- Not touched: `manifests/documentation.yaml`, `docs/WORKLOG.md`, `docs/AI_HANDOFF/archive/**`, `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md`.

---

## Reviewer Verdict

- REVIEWER_TOOL: claude-code
- REVIEWER_MODEL: claude-opus (unic-smart — reviewer-role binding per `handoff.reviewer.model`; deployment ID not introspectable in this harness). Model-check: DIFFERS from EXECUTOR_MODEL (claude-sonnet / unic-code) → proceed.
- Verdict: `approved`

### Fresh verification output (re-run on main tree, HEAD 7f526a0 — post-merge)

```
$ yarn test tests/consistency/docArchiveLinks.test.js
✓ tests/consistency/docArchiveLinks.test.js (5 tests)
Test Files 1 passed (1) — Tests 5 passed (5)

$ yarn test tests/consistency/docRegistry.test.js tests/hooks/projectImportantHook.test.js tests/core/uninstall.test.js
✓ tests/core/uninstall.test.js (57)  ✓ tests/consistency/docRegistry.test.js (12)  ✓ tests/hooks/projectImportantHook.test.js (10)
Test Files 3 passed (3) — Tests 79 passed (79)
(executor's docRegistry failure confirmed worktree-environmental; fully green on main — no missing mirror entries)

$ wc -l docs/PROJECT_IMPORTANT_SPEC.md docs/archive/specs/PROJECT_IMPORTANT_SPEC.md
  44 docs/PROJECT_IMPORTANT_SPEC.md
1410 docs/archive/specs/PROJECT_IMPORTANT_SPEC.md

$ grep -rn "PROJECT_IMPORTANT_SPEC" src/ tests/ | grep -v archive/specs
→ only hits inside tests/consistency/docArchiveLinks.test.js itself (live-record path resolves). No stale references.
```

### Independent spot-checks (beyond Verification Commands)

- Byte-verbatim move confirmed: `git show 9e56be5^:docs/PROJECT_IMPORTANT_SPEC.md | cmp - docs/archive/specs/PROJECT_IMPORTANT_SPEC.md` → identical; first 3 bytes `23 20 53` (no UTF-8 BOM); 0 CR bytes (LF-only preserved).
- `git log --follow -- docs/archive/specs/PROJECT_IMPORTANT_SPEC.md` → `9e56be5` ← `3eb224d` — rename history intact.
- Live record (44 lines) contains `Status: ACCEPTED`, 5 decision bullets, archive link, and links to `src/core/projectImportant.js`, `src/core/uninstall.js`, `src/cli/commands/install.js`, `.claude/hooks/`, `.claude/ukit/runtime/project-important.mjs`, and the 3 test files — all resolve on disk.
- Comment-pointer edits in `src/core/projectImportant.js`, `src/core/uninstall.js`, `tests/hooks/projectImportantHook.test.js`, `tests/core/uninstall.test.js` all point at `docs/archive/specs/PROJECT_IMPORTANT_SPEC.md` (comment-only, no logic touched).
- Scope respected: `manifests/documentation.yaml`, `docs/WORKLOG.md`, `docs/AI_HANDOFF/archive/**`, `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md` untouched by TASK-004's portion of the commit.

### Findings

- P3 (cosmetic, no fix required): `tests/consistency/docArchiveLinks.test.js:64` — the `liveAlias` exemption is unreachable for correctness today (`docs/PROJECT_IMPORTANT_SPEC.md` exists, so `existsSync` already passes); if the live record were ever deleted, this branch would mask the dangling ref. Mitigated by test 1's explicit `fs.existsSync(LIVE)`-equivalent check, so no action needed.
- No P0/P1/P2 findings. Diff matches spec exactly; tests genuinely assert the acceptance criteria (not tautologies).
