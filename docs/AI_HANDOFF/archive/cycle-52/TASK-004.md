# TASK-004 — M07 source wiring: shadow evaluator, route integration, CI coverage guard

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (M07 layering, step 3)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-008, FR-009, FR-010; §6 Integration
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Wire the decision plane into `src/index/taskRouting.js` behind `decisionPlane.stage` (off→zero cost; shadow→receipt only, deterministic policy authoritative; canary→validated preflight applied, fallback = decision-table-v2), add the redacted shadow evaluator, and ship the allowlisted CI coverage guard.

## Target Files

- `src/index/taskRouting.js` — stage-gated decision-plane hook in `deriveTaskRoute`/`buildRouteSummary`; deadline-bounded; fallback to `resolveModelTier` deterministic path; zero behavior change at `off`.
- `src/decision/shadow.js` (new) — `runShadowDecisions({route,config,transport})` → redacted receipt `{decisionKeys,probabilityBands,outcomeClass,checkpoint,latencyClass,fallbackCode,agreement}`; never state text/prompts/secrets.
- `scripts/audit/decision-coverage.mjs` (new) — CI guard: registered consequential decisions vs `DECISION_REGISTRY`; exit 1 on unregistered non-allowlisted; allowlist at `docs/pstack/decision-coverage-allowlist.json`.
- `docs/pstack/decision-coverage-allowlist.json` (new) — committed allowlist `[{key,reason,owner}]` per FR-010.

## Progress

<!-- milestone entries appended by executor -->
- 2026-09-24T01:33+07:00 · milestone: red-tests · last-green: none · files: tests/decision/shadow.test.js, tests/scripts/decisionCoverage.test.js, tests/index/taskRouting.test.js · drift: none
- 2026-09-24T01:44+07:00 · milestone: green-verify · last-green: 121 tests pass + coverage guard exit 0 · files: src/decision/shadow.js, src/decision/preflight.js, src/index/taskRouting.js, scripts/audit/decision-coverage.mjs, docs/pstack/decision-coverage-allowlist.json · drift: src/decision/preflight.js — empty-candidate choice questions made encodeQuestion throw inside requestBatch; builder now substitutes the deterministic baseline singleton or drops undecidable questions (atomic group follows asked questions)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | stage `shadow` + fake transport | route output identical to baseline + redacted shadow receipt emitted | shadow fixture |
| 2 | unit (happy) | coverage guard on committed allowlist | exit 0 | repo state |
| 3 | edge (off) | `decisionPlane.stage='off'` | zero transport calls, byte-identical routeSummary | off config |
| 4 | edge (fault) | transport outage during shadow | deterministic baseline returned, one bounded diagnostic, no throw | failing transport |
| 5 | edge (redaction) | state containing prompt/source/secret | receipt carries codes/bands only; sensitive gate blocks transport | sensitive fixture |
| 6 | edge (guard) | seeded unregistered consequential decision | audit exits 1 naming the key | fixture with extra decision point |
| 7 | regression | decision-table-v2 fallback | `resolveModelTier` still resolves tier/effort when plane off/unavailable | existing suite |

## Test Files

- `tests/decision/shadow.test.js` (new)
- `tests/scripts/decisionCoverage.test.js` (new)
- `tests/index/taskRouting.test.js` — extend (stage-off byte-identity + shadow receipt)

## Verification Commands

```bash
yarn test tests/decision/shadow.test.js tests/scripts/decisionCoverage.test.js tests/index/taskRouting.test.js tests/core/decisionTableV2.test.js
node scripts/audit/decision-coverage.mjs
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] `off` → zero calls + byte-identical route; `shadow` → receipt only; fallback proven.
- [ ] Coverage guard exits 0 on allowlist, 1 on seeded gap.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-003 (consumes registry + preflight + lease)

## Interfaces

- Consumes: `DECISION_REGISTRY`, `buildPreflightBatch`, `validatePreflightAnswers`, `applyPreflight`, `createLease`, `invalidateLease` (TASK-003); `createDecisionClient`, `buildStatePacket` (TASK-002); `resolveModelTier` (existing fallback).
- Produces: `runShadowDecisions({route,config,transport})→receipt`; routeSummary gains additive `decisionPlane` shadow field (stage≠off only); `scripts/audit/decision-coverage.mjs` CLI.

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Budget-validator note: Target Files = 4 (> maxTargetFiles=3). Dismissed — the 4th file `docs/pstack/decision-coverage-allowlist.json` is a small committed JSON allowlist that is part of the same coverage-guard deliverable as `scripts/audit/decision-coverage.mjs` (P2.5 Round-1 finding 1 required it be a declared target). Splitting it into its own task would be ceremony without value.

---

## Executor Report

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:feature-implementer (W4T004)
STATUS: PASS

SUMMARY: Wired the decision plane into `deriveTaskRoute`/`buildRouteSummary` behind `decisionPlane.stage` (off → zero cost, byte-identical; shadow → redacted receipt only; canary/default → validated preflight bundle attached, blocked/invalid → deterministic fallback bundle). Added `src/decision/shadow.js` (`runShadowDecisions` → `{receipt, preflight}`; receipt = `{decisionKeys, probabilityBands, outcomeClass, checkpoint, latencyClass, fallbackCode, agreement}` — codes/bands only), `scripts/audit/decision-coverage.mjs` (FR-010 heuristic + `@decision-point` annotations + allowlist), and `docs/pstack/decision-coverage-allowlist.json` (13 deterministic entries; 2 registry-covered via new annotations on `deriveRouteIntentKind`/`deriveExecutionMode`). Fixed a latent TASK-003 defect: choice questions with empty candidates made `encodeQuestion` throw inside `requestBatch` — `buildPreflightBatch` now substitutes the deterministic baseline singleton or drops undecidable questions.

TEST_PLAN_FOLLOWED: task §Test Cases — all 7 cases covered (shadow happy, guard allowlist pass, off byte-identity, transport outage, redaction/sensitive gate, seeded-gap exit 1, decision-table-v2 regression via tests/core/decisionTableV2.test.js).

FILES_CHANGED:
  - src/decision/shadow.js: new — stage-gated shadow evaluator + redacted receipt + baseline agreement
  - src/decision/preflight.js: empty-candidate choice questions get deterministic singleton or are dropped (atomic group follows asked questions)
  - src/index/taskRouting.js: decisionPlaneOptions seam + stage-gated hook in deriveTaskRoute; decisionPlane param in buildRouteSummary; two @decision-point annotations
  - scripts/audit/decision-coverage.mjs: new — CI coverage guard (exit 0 covered / exit 1 uncovered or invalid allowlist)
  - docs/pstack/decision-coverage-allowlist.json: new — 13 allowlisted deterministic points
  - tests/decision/shadow.test.js: new — 8 tests
  - tests/scripts/decisionCoverage.test.js: new — 5 tests
  - tests/index/taskRouting.test.js: +4 decisionPlane stage-gating tests

RED_OUTPUT: |
  ❯ tests/scripts/decisionCoverage.test.js (5 tests | 5 failed) 121ms
    × exits 0 on the committed allowlist — every discovered point covered
    × a seeded unregistered consequential decision exits 1 naming the key
    × a seeded @decision-point annotation with an unregistered key exits 1
    × a seeded @decision-point annotation with a registered key stays covered
    × an allowlist entry with an invalid reason exits 1
  FAIL  tests/decision/shadow.test.js — Failed to load url ../../src/decision/shadow.js. Does the file exist?
  FAIL  tests/index/taskRouting.test.js > decisionPlane stage gating > stage 'shadow' → redacted receipt
  FAIL  tests/index/taskRouting.test.js > decisionPlane stage gating > transport outage → baseline + diagnostic
  (off/disabled byte-identity tests passed pre-wiring — regression guards)

VERIFICATION:
  command: yarn test tests/decision/shadow.test.js tests/scripts/decisionCoverage.test.js tests/index/taskRouting.test.js tests/core/decisionTableV2.test.js
  result: 121 pass / 0 fail
  output_excerpt: |
    ✓ tests/decision/shadow.test.js (8 tests) 10ms
    ✓ tests/core/decisionTableV2.test.js (11 tests) 8ms
    ✓ tests/index/taskRouting.test.js (97 tests) 1293ms
    ✓ tests/scripts/decisionCoverage.test.js (5 tests) 175ms
    Test Files  4 passed (4)
    Tests  121 passed (121)
  command: node scripts/audit/decision-coverage.mjs
  result: exit 0
  output_excerpt: |
    decision-coverage: ok — 15 decision points covered (registry: 2, allowlisted: 13)

ISSUES: tests/consistency/* failures in the worktree are pre-existing environment artifacts — gitignored files (CLAUDE.md, AGENTS.md, .omp/, .ukit/) absent from the worktree; unrelated to this change. Canary "apply" records the validated bundle on routeSummary.decisionPlane.preflight; real host binding is out of scope (no host-capabilities producer exists yet — applyPreflight runs with host=null).

HANDOFF_TO_REVIEWER: yes — STATUS PASS, all §Test Cases green, verification commands pass fresh.
NEXT: ready for review

## Reviewer Verdict

VERDICT: CRITICAL
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn test tests/decision/shadow.test.js tests/scripts/decisionCoverage.test.js tests/index/taskRouting.test.js tests/core/decisionTableV2.test.js
  result: 119 pass / 2 fail — decisionCoverage.test.js: "exits 0 on the committed allowlist" + "seeded @decision-point annotation with a registered key stays covered" both fail (guard exits 1)
  command: node scripts/audit/decision-coverage.mjs
  result: exit 1 — "UNCOVERED route-task.mjs:resolveResumableRunStage; decision-coverage: FAIL — 1 uncovered"
TEST_PLAN_COVERAGE: all-followed — 7/7 rows implemented with real assertions (34 expects in shadow.test.js, 10 in decisionCoverage.test.js, +4 stage-gating tests in taskRouting.test.js). RED_OUTPUT is real failing-test output.
FINDINGS:
  critical:
    - file: docs/pstack/decision-coverage-allowlist.json — missing entry for `route-task.mjs:resolveResumableRunStage`. TASK-007 (wave 5, commit 0b55be1d) added `export function resolveResumableRunStage` to template_project/.claude/ukit/index/route-task.mjs:2036 — a scanned file — returning from ≥2-member choice set ROUTE_SCHEMA_STAGES, so the guard correctly flags it. The guard itself works as designed (true positive, deterministic stage resolver); fix = add `{"key":"route-task.mjs:resolveResumableRunStage","reason":"deterministic","owner":"template_project/.claude/ukit/index/route-task.mjs"}` to the allowlist. Until then `node scripts/audit/decision-coverage.mjs` exits 1 on main and 2 guard tests fail.
  important: none
  minor:
    - file: src/decision/preflight.js:236 — `atomicQuestionGroups: [questions.map(q => q.decisionKey)]` emits `[[]]` if every question is dropped; harmless today (lane/effort/rigor/capability/depth candidates are never all empty) but an empty atomic group is a malformed batch shape if that ever changes.
NEXT_STATUS_FOR_INDEX: critical_block
NOTES: TASK-004's own diff is correct — stage gating, redacted receipt, fallback, and the guard all match FR-008/009/010; the failure is a cross-wave interaction (TASK-007's new decision point needs allowlisting in this task's file). Executor model equals reviewer model — covered by Model-Tier Guard Override below.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: single-model harness (devin/swe-2 only); override approved by human 2026-09-23 for cycle C52

## Reviewer Verdict (re-review)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn test tests/decision/shadow.test.js tests/scripts/decisionCoverage.test.js tests/index/taskRouting.test.js tests/core/decisionTableV2.test.js
  result: 121 pass / 0 fail (4 files)
  command: node scripts/audit/decision-coverage.mjs
  result: exit 0 — "decision-coverage: ok — 18 decision points covered (registry: 2, allowlisted: 16)"
TEST_PLAN_COVERAGE: all-followed — 7/7 rows implemented with real assertions; RED_OUTPUT from round 1 is real failing-test output.
FINDINGS:
  critical: none — round-1 critical resolved: `route-task.mjs:resolveResumableRunStage` now allowlisted (docs/pstack/decision-coverage-allowlist.json:42-46); guard exits 0, 18 covered.
  important: none
  minor:
    - file: src/decision/preflight.js:236 — `atomicQuestionGroups: [questions.map(q => q.decisionKey)]` emits `[[]]` if every question is dropped; harmless today (lane/effort/rigor/capability/depth candidates are never all empty) but an empty atomic group is a malformed batch shape if that ever changes.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Re-review confirms the allowlist fix on main resolves the cross-wave gap; TASK-004's stage gating, redacted receipt, deterministic fallback, and coverage guard all match FR-008/009/010. Executor model equals reviewer model — covered by the Model-Tier Guard Override already on this file (human-approved 2026-09-23, cycle C52).
