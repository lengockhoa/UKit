# TASK-002 — ompConfigMerge: coerce preserved `prompt` bash.patterns → `allow` (not `deny`)

- Status: `done`
- Size: `S`
- Owner: `-`
- Reviewer: `claude-opus-4-6 (unic-smart)` — planned
- EXECUTOR_MODEL: `claude-sonnet-4-6 (unic-code)` — planned
- REVIEWER_MODEL: `claude-opus-4-6 (unic-smart)` — planned
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 item 2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-004, §10, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`mergeOmpConfig` currently rewrites preserved user `bash.patterns` entries
with `approval: prompt` to `deny`. Under `approvalMode: yolo` a `deny` is a
silent hard block — a legacy broad pattern (worst case `*`) becomes a global
brick after `ukit update`, which is the over-blocking the user reports.
Coerce `prompt` → `allow` instead: behavior-identical to the trailing `*`
allow, honest about what an unattended install can do, and still reported.

## Target Files

- `src/core/ompConfigMerge.js` — line ~142-146: `approval === 'prompt'` →
  write `allow` (was `deny`); keep pushing the match string to
  `report.coercedPromptPatterns` (or rename the field — see Interfaces).
  Update the §7.4 comment to explain the coercion direction.
- `tests/core/ompConfigMerge.test.js` — update/extend cases below.

## Progress

- 2026-09-20T00:21+07:00 · milestone: RED — 3 failing tests proving prompt→deny coercion (case 4 + cycle41-1/4: `expected 'deny' to be 'allow'`) · last-green: none (RED by design) · files: tests/core/ompConfigMerge.test.js · drift: none
- 2026-09-20T00:22+07:00 · milestone: GREEN — prompt→allow coercion implemented, all tests pass · last-green: tests/core/ompConfigMerge.test.js 18/18; tests/manifest/c35CompletionLoop.test.js + c38ApprovalInvariants.test.js 15/15 · files: src/core/ompConfigMerge.js, tests/core/ompConfigMerge.test.js, docs/AI_HANDOFF/tasks/TASK-002.md · drift: CLAUDE.md+AGENTS.md copied into worktree (untracked gitignored root files absent from worktree checkout — needed by c35 test; not committed)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | preserved `{match: "docker *", approval: "prompt"}` merges to `approval: "allow"` and is recorded in the report | merged patterns contain `{match: "docker *", approval: "allow"}`; report field contains `docker *` | existing config with legacy prompt pattern + rendered template |
| 2 | regression | preserved `{match: "*", approval: "prompt"}` does NOT become a global deny | merged `bash.patterns` has no `deny` for `*`; every routine command still resolves allow | fixture with `*`-prompt pattern |
| 3 | edge — null/absent | existing config with no `bash.patterns` (or empty array) → merge unchanged, report fields empty | rendered surface byte-stable; `coercedPromptPatterns` empty | template-only existing config |
| 4 | edge — mixed | config with one `prompt`, one `deny`, one `allow` preserved pattern → only the prompt entry coerced; deny/allow pass through untouched | exactly one coercion recorded; deny entry still `deny` | fixture with all three |

## Test Files

- `tests/core/ompConfigMerge.test.js` — all cases.

## Verification Commands

```bash
yarn test tests/core/ompConfigMerge.test.js
yarn test tests/manifest/c35CompletionLoop.test.js tests/manifest/c38ApprovalInvariants.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS fresh.
- [ ] A preserved `prompt` pattern never renders as `deny` in merged output.
- [ ] Report still records every coerced match string.
- [ ] Reviewer verdict APPROVED / APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: merged `bash.patterns` coercion semantics +
  `report.coercedPromptPatterns: string[]` (name may be renamed by executor;
  if renamed, TASK-003's doctor audit must use the new name — leave a
  Discussion note with the final field name).

---

## Discussion

### 2026-09-20 · planner · claude-opus-4-6 (unic-smart)
Why `allow` not `deny`: under yolo, everything not denied runs anyway — a
prompt→deny coercion only ADDS false blocks, never real safety (the
canonical deny set + hook still gate destructive ops). If the executor
renames `coercedPromptPatterns`, post the final name here for TASK-003.

### 2026-09-20 · executor · claude-sonnet-4-6 (unic-code)
Field name unchanged: `report.coercedPromptPatterns` — TASK-003 can rely on
the existing name. Coercion direction flipped prompt→allow; preserved
`deny`/`allow` entries pass through untouched (cycle41-4 test guards this).

---

<!-- Phase 3 executor appends `## Executor Report` below this line. -->

## Executor Report

- EXECUTOR_TOOL: Claude Code (Agent tool, worktree isolation)
- EXECUTOR_MODEL: claude-sonnet-4-6 (unic-code)
- EXECUTOR_SUBAGENT: worktree `agent-a5ecc12e8fa27c514`
- RED_OUTPUT:

```
 FAIL tests/core/ompConfigMerge.test.js > mergeOmpConfig > case 4: prompt coercion — pattern prompt→allow (cycle-41), custom approval prompt dropped
AssertionError: expected 'deny' to be 'allow' // Object.is equality

 FAIL tests/core/ompConfigMerge.test.js > mergeOmpConfig > cycle41-1: preserved {match: "docker *", approval: "prompt"} merges to allow + recorded in report
AssertionError: expected 'deny' to be 'allow' // Object.is equality

 FAIL tests/core/ompConfigMerge.test.js > mergeOmpConfig > cycle41-4: mixed prompt/deny/allow — only prompt coerced; deny+allow pass through untouched
AssertionError: expected 'deny' to be 'allow' // Object.is equality

Tests  3 failed | 15 passed (18)
```

### What changed

- `src/core/ompConfigMerge.js` (~line 142): preserved `bash.patterns` entry
  with `approval: 'prompt'` now re-emitted as `approval: 'allow'` (was
  `'deny'`); match string still pushed to `report.coercedPromptPatterns`.
  §7.4 comment rewritten to explain the coercion direction — under rendered
  yolo a deny is a silent hard block, so prompt→deny only added false bricks
  (worst case legacy `*` denying all bash) with zero real safety; canonical
  deny set + block-dangerous hook still gate destructive commands.
- `tests/core/ompConfigMerge.test.js`: case 4 updated to expect `allow`; four
  new `cycle41-*` tests covering all §Test Cases rows (unit, `*`-prompt
  regression, absent-patterns edge, mixed prompt/deny/allow edge).

### Field name

`report.coercedPromptPatterns` kept unchanged — no rename needed, TASK-003's
doctor audit can rely on the existing name.

### Verification (all run, all green)

```bash
yarn test tests/core/ompConfigMerge.test.js
# ✓ 18/18 passed

yarn test tests/manifest/c35CompletionLoop.test.js tests/manifest/c38ApprovalInvariants.test.js
# ✓ 15/15 passed
```

Note: `tests/manifest/c35CompletionLoop.test.js` requires repo-root
`CLAUDE.md`/`AGENTS.md`; both are gitignored+untracked so they don't exist in
a fresh worktree checkout — copied from the main repo dir for verification
only (not committed).

## Reviewer Verdict

- Verdict: **approved**
- Reviewer: claude-opus-4-6 (unic-smart) — P4 review, cycle-41
- Date: 2026-09-20

### Findings

1. **Only `prompt` is coerced.** `src/core/ompConfigMerge.js` ~line 147: the
   `if (approval === 'prompt')` branch sets `allow` (was `deny`) and still
   records `pattern.match` in `report.coercedPromptPatterns`. Preserved
   `deny`/`allow` entries pass through untouched — `cycle41-4` asserts
   `git push *` stays `deny` alongside a coerced `docker *`. Deny precedence
   intact.
2. **No promotion of dangerous patterns.** Worst case: a preserved
   `prompt` on e.g. `rm -rf *` coerces to `allow`, but per the template's own
   match semantics an `allow` only matches an ENTIRE non-compound command —
   it never masks a `deny` on a segment. Canonical deny entries still gate
   hard targets, and the fail-closed block-dangerous hook still scans every
   Bash call on both hosts, so coercion cannot open a destructive path —
   it only removes false bricks (verified `cycle41-2`: `*`-prompt merges to
   `allow`, no `*` deny appears).
3. **Rationale sound:** under rendered yolo an `allow` pattern is
   behavior-identical to the trailing `*` allow for routine commands —
   prompt→deny added only silent blocks, never safety.
4. **Re-verified this review:** `yarn vitest run
   tests/core/ompConfigMerge.test.js` → 18/18 PASS; combined batch with
   c41RmDenyScope/permissionPolicy/c38ApprovalInvariants → 50/50 PASS.

### Minor observations (non-blocking)

- `cycle41-2`'s comment "only the canonical `rm -rf *` deny survives"
  describes the small `RENDERED` fixture's deny, not the real post-TASK-001
  rendered surface (which has no `rm -rf *`). Slightly stale wording; the
  assertion itself (no `*` deny) is correct. Cosmetic only.
