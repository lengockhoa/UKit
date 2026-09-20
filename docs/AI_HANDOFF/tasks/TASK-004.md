# TASK-004 — Approval-surface invariant tests (audit §7 silent-revert class)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-008; audit §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Add semantic invariant/regression tests so a later wave cannot silently
reintroduce `prompt`/`ask` into the unattended approval surface or lose deny
coverage — the exact class of the `405cc64b` wave-2 revert that only
`c33ApprovalSurface.test.js` happened to catch.

## Target Files

- `tests/manifest/c38ApprovalInvariants.test.js` — new
- Read-only subjects: `templates/.omp/config.yml`,
  `templates/.omp/hooks/pre/ukit-bridge.js`,
  `templates/.claude/settings.json`,
  `tests/hooks/ompHookBridge.test.js`,
  `tests/manifest/c33ApprovalSurface.test.js` (verify coverage, do not
  duplicate)

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | invariant | `omp approval map has no prompt/ask` | every `tools.approval.*` is allow-or-deny after render; `approvalMode` pinned (yolo) | rendered template |
| 2 | invariant | `bash.patterns has no prompt approval` | no `approval: prompt` entries | rendered template |
| 3 | invariant | `claude deny set covers canonical destructive list` | hard-reset, force-push (both spellings), and the root/home/parent recursive-delete entries all present in deny | settings.json |
| 4 | regression | `seeded revert → RED` | flipping one approval to `prompt` in a fixture fails the invariant | fixture copy |
| 5 | edge | `legit edits still pass` | assertions are semantic (parsed YAML/JSON), not byte-diff — comment/ordering changes pass | template variants |

## Test Files

- `tests/manifest/c38ApprovalInvariants.test.js` (new)

## Verification Commands

```bash
yarn test tests/manifest/c38ApprovalInvariants.test.js tests/manifest/c33ApprovalSurface.test.js tests/hooks/ompHookBridge.test.js
yarn test
```

## Acceptance Criteria

- [ ] Invariants fail RED on a seeded `prompt`/`ask` revert (paste output).
- [ ] Invariants pass on current templates post-TASK-003 (incl. gated eval).
- [ ] No duplication of c33 coverage — new file asserts invariants c33 doesn't.
- [ ] Full `yarn test` green at wave boundary.

## Dependencies

- TASK-003 — eval line shape changes (`eval: {{omp.evalApproval}}` →
  `deny`/`allow`); invariants must accept both rendered values, never `prompt`.

## Interfaces

- Consumes: `omp.evalApproval` render output (TASK-003) — the eval entry is
  `allow|deny`, both legal.
- Produces: invariant contract consumed by TASK-007 matrix (prompt-reachability
  row) and TASK-006 doctor (unattended-prompt FAIL class).

---

## Discussion

### 2026-09-20 · planner · claude-sonnet-4-6
Current state verified at plan time: `templates/.omp/config.yml` pins
`approvalMode: yolo` + all-allow approval map (C35 TASK-009);
`tests/hooks/ompHookBridge.test.js` covers ask→block; c33/c34/c35 manifest
tests exist. The gap is a *semantic invariant* suite that fails loudly when
any wave reintroduces promptability — write the fixture-based RED test first.

---

