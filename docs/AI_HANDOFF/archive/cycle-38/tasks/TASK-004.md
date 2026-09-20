# TASK-004 — Approval-surface invariant tests (audit §7 silent-revert class)

- Status: `pending_review`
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

- 2026-09-20T21:00:45+07:00 · milestone: invariant-suite-green · last-green: c38ApprovalInvariants 11/11 + c33 + ompHookBridge 113/113 + full suite 2915/2915 · files: tests/manifest/c38ApprovalInvariants.test.js · drift: none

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

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-4-6 (subagent contract tier: unic-code)
EXECUTOR_SUBAGENT: Claude:feature-implementer
SUMMARY: Added tests/manifest/c38ApprovalInvariants.test.js — a semantic (parsed-YAML/JSON) invariant suite guarding the §7 accidental-revert class: rendered omp approval map must contain only allow/deny with approvalMode pinned yolo, bash.patterns must carry no prompt/ask, claude settings.json deny set must keep the canonical destructive list, seeded prompt/ask/unpin fixtures must fail RED, and reorder/new-allow edits must still pass.
TEST_PLAN_FOLLOWED: task §Test Cases (all 5 rows mapped to describes 1-5; plus a read-only bridge ask→block contract check covering the templates/.omp/hooks/pre/ukit-bridge.js subject).
FILES_CHANGED:
  - tests/manifest/c38ApprovalInvariants.test.js: new — 11 tests across 6 describes
TESTS_ADDED:
  - tests/manifest/c38ApprovalInvariants.test.js: invariant 1 (rendered map allow/deny ×3 eval postures), invariant 2 (bash.patterns no prompt/ask), invariant 3 (claude deny canonical list), invariant 4 (seeded prompt / ask / unpinned-approvalMode fixtures fail), invariant 5 (reorder + new-tool legit edits pass; new-tool prompt fails), bridge ask→block contract
RED_OUTPUT (seeded `write: allow` → `write: prompt` in templates/.omp/config.yml, then vitest):
  FAIL tests/manifest/c38ApprovalInvariants.test.js > invariant 1 — rendered omp approval map has no prompt/ask > all tools.approval.* ∈ {allow, deny} and approvalMode pinned — eval denied (default)
  AssertionError: tools.approval.write = "prompt" — prompt/ask dead-ends under unattended (§7 class): expected false to be true
  FAIL invariant 1 (eval denied, explicit off) — same assertion
  FAIL invariant 1 (eval allowed, opt-in) — same assertion
  FAIL invariant 5 — reordering approval keys: 'AssertionError: tools.approval.write = "prompt"…' was thrown
  FAIL invariant 5 — new tool allow/deny passes: 'AssertionError: tools.approval.write = "prompt"…' was thrown
  Test Files 1 failed (1) | Tests 5 failed | 6 passed (11)
  (template restored to `write: allow` immediately after; seeded revert was temporary proof only)
VERIFICATION:
  command: ./node_modules/.bin/vitest run tests/manifest/c38ApprovalInvariants.test.js tests/manifest/c33ApprovalSurface.test.js tests/hooks/ompHookBridge.test.js
  result: 113 pass / 0 fail (3 files)
  command: ./node_modules/.bin/vitest run   (full suite, worktree root)
  result: 2915 pass / 0 fail (198 files)
  output_excerpt: |
    ✓ tests/manifest/c33ApprovalSurface.test.js (3 tests)
    ✓ tests/manifest/c38ApprovalInvariants.test.js (11 tests)
    ✓ tests/hooks/ompHookBridge.test.js (99 tests)
     Test Files 3 passed (3) | Tests 113 passed (113)
    —
     Test Files 198 passed (198) | Tests 2915 passed (2915)
ISSUES: Worktree needed `node bin/ukit install` (gitignored live files: .omp/hooks bridge for ompHookBridge.test.js) + `yarn install --frozen-lockfile` + `yarn docs:render` — a node_modules symlink to the main repo tripped block-dangerous.sh canonical-path containment, and fresh-install docs lacked the repo Release Policy mirror. All resolved; zero tracked-file drift (git status clean except the new test + this task file).
HANDOFF_TO_REVIEWER: yes — set pending_review in INDEX.md
NEXT: ready for review — reviewer must be a different model than claude-sonnet-4-6
```

---

