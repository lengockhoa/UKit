# TASK-208 — Host capability matrix with evidence states (DOC-202)

- Status: `ready`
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
