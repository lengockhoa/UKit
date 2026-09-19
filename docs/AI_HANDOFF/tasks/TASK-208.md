# TASK-208 — Host capability matrix with evidence states (DOC-202)

- Status: `pending_review`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-003, FR-004, §7 (manifest schema)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Create `manifests/hostCapabilities.yaml` (machine-readable capability × host grid with `tested|observed|unknown` evidence states) and `docs/HOST_CAPABILITY_MATRIX.md` (human table), locked together by a consistency test.

## Target Files

- `manifests/hostCapabilities.yaml` — NEW, schema per SPEC §7 (hosts: claude-code, codex, opencode, omp; capabilities: skills, subagents, hooks, session-start-injection, stop-gate, slash-commands, owner-file-injection, settings-env, context-files)
- `docs/HOST_CAPABILITY_MATRIX.md` — NEW, ≤80 lines: table `Capability | Claude Code | Codex | OpenCode | omp` + legend
- `tests/consistency/hostCapabilityMatrix.test.js` — NEW

(No `manifests/documentation.yaml` edit — registry entry for both new files is batched into TASK-207 per PLAN §7.)

## Progress

<!-- append milestone entries per handoff.milestoneIntervalMin -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit/happy | manifest parses, all 4 hosts × 9 capabilities present | every cell has `state ∈ {tested, observed, unknown}` | real manifest |
| 2 | happy | doc table states == manifest states | parsed markdown cells match manifest cell-for-cell | real doc + manifest |
| 3 | edge (missing evidence) | `state: tested` without existing `evidence` file | test fails naming host+capability | synthetic manifest fixture (bad evidence path) |
| 4 | edge (unknown allowed) | `state: unknown` needs no evidence | passes; `observed` requires a note/evidence string | fixture |
| 5 | edge (schema) | unknown host key / extra capability rejected | validation reports it | fixture |

## Test Files

- `tests/consistency/hostCapabilityMatrix.test.js`

## Verification Commands

```bash
./node_modules/.bin/vitest run tests/consistency/hostCapabilityMatrix.test.js tests/consistency/docRegistry.test.js
```

## Acceptance Criteria

- [ ] Manifest + doc created; every capability is `tested`, `observed`, or `unknown` — no bare claims.
- [ ] Every `tested` cell cites an existing `tests/**` path (fill real evidence from tests/consistency/*, tests/hooks/*, tests/integration/*).
- [ ] Doc table parses back to identical states.
- [ ] All §Test Cases PASS; no unrelated changes.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- Soft: TASK-207 (same wave) adds the registry entries for both new files — wave-boundary `docRegistry.test.js` coverage requires them; no code dependency.

## Interfaces

- Consumes: `(none)` from other tasks at runtime.
- Produces: `manifests/hostCapabilities.yaml` consumed by `tests/consistency/hostCapabilityMatrix.test.js`; referenced by DOC-3xx path-scoped-rules work. Schema: `version: 1; hosts: { <host>: { <capability>: { state, evidence? } } }`.

---

## Discussion

(chưa có comment)

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->

## Executor Report

- EXECUTOR_TOOL: Claude Code / EXECUTOR_MODEL: claude-sonnet-4-6 / EXECUTOR_SUBAGENT: none (direct execution) / RED_OUTPUT: `tests/consistency/hostCapabilityMatrix.test.js — 6 failed (6), ENOENT manifests/hostCapabilities.yaml` (first run, before manifest+doc existed)
- TDD: test file written first, ran RED (6/6 fail, manifest unreadable), then manifest + doc implemented, GREEN.
- States grounded by surveying `tests/`: `tested` only where an existing automated test covers the shipped artifact (installPipeline, artifactReferenceIntegrity, instructionRender, mappingFingerprint, tests/hooks/*, repairBrokenHooks, ompAgentParity). Cells without automated coverage are `observed` (with note) or `unknown`.
- Verification (fresh run, worktree cwd, main-repo vitest binary):
  - `vitest run tests/consistency/hostCapabilityMatrix.test.js` → **6/6 PASS**
  - `vitest run tests/consistency/docRegistry.test.js` → 2 failures: (a) 9 schema problems are **pre-existing** in this worktree (CLAUDE.md, AGENTS.md, docs/WORKLOG_ARCHIVE.md absent on disk — confirmed identical failure with all my files stashed); (b) coverage failure `docs/HOST_CAPABILITY_MATRIX.md` uncovered — **expected**, registry entry is batched into TASK-207 per SPEC §15 / task Dependencies.
- Files changed:
  - `manifests/hostCapabilities.yaml` (NEW — version 1, 4 hosts × 9 capabilities, all cells `tested|observed|unknown`)
  - `docs/HOST_CAPABILITY_MATRIX.md` (NEW — table + legend + evidence pointers, ≤80 lines)
  - `tests/consistency/hostCapabilityMatrix.test.js` (NEW — 6 cases per §Test Cases incl. fixture-driven edges)
- Deviations: `observed` cells carry a `note` field (validator also accepts `evidence` string) since SPEC schema shows `evidence?` optional; doc table cell states match manifest cell-for-cell.
- No commits made.

## Reviewer Verdict

- REVIEWER_MODEL: kimi-k2.5 (Moonshot AI) — different model than executor (claude-sonnet-4-6)
- Verdict: `approved`
- Date: 2026-09-19 | Reviewed on main @ 879dc94

### Verification (fresh re-runs on main)

- `vitest run tests/consistency/hostCapabilityMatrix.test.js tests/consistency/docRegistry.test.js` → 6/6 + 14/14 PASS on merged main (executor's two worktree-only failures were env-seeding artifacts; registry coverage resolved by TASK-207 batching as planned).
- All 11 `tested` evidence paths verified on disk: installPipeline, mappingFingerprint, skillRouterHook, reinjectContextHook, stopCoordinator, artifactReferenceIntegrity, instructionRender, repairBrokenHooks, ompAgentParity, ompHookBridge (+ ompCommandParity cited in a note) — all exist.
- `docs/HOST_CAPABILITY_MATRIX.md` ≤80 lines, table parses cell-for-cell equal to manifest (enforced by test 2, green).

### Findings

- Schema matches FR-003 exactly: version 1, 4 hosts × 9 capabilities, states ∈ {tested, observed, unknown}; `tested` requires `tests/**` evidence path (existence-enforced), `observed` requires note/evidence string. `unknown` cells legitimately have none.
- Conservative claim discipline: e.g. opencode/omp `context-files` marked `observed` rather than `tested` where coverage is indirect — no bare claims.
- No unrelated changes; no registry edit needed (batched into TASK-207 per SPEC §15, correct).
