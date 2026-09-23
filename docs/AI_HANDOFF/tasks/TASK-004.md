# TASK-004 — Stage-key shadow rollout: shipped config flip + rollback doc

- Status: `pending_review`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-005; §7; §13; §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Roll `routing.rigor.stage`, `routing.fastPath.stage`, `routing.escalation.stage`
from `off` to `shadow` in the shipped config (and this repo's own install config),
keeping `routeSchema` at `off` and code defaults at `off`, and update the
named-keys table in MIGRATION_ROLLBACK.md.

## Target Files

- `template_project/ukit/storage/config.json` + `.ukit/storage/config.json` — set `routing.rigor.stage`, `routing.fastPath.stage`, `routing.escalation.stage` to `"shadow"`; `routeSchema.stage` stays `"off"`. `.ukit/storage/config.json` currently has NO `routing` block — add it with all four keys (routeSchema `off`, three at `shadow`) so the two files carry the same block.
- `docs/pstack/MIGRATION_ROLLBACK.md` — named-keys table: the three rows' default column → `"shadow"` (shipped), with a note that the code default remains `off` and rollback = `stage:"off"` or key removal.
- `tests/manifest/stageRollout.test.js` (new) — pins the rollout state.

## Progress

<!-- Executor appends milestone entries here per tasks/_TEMPLATE.md contract. -->
- 2026-09-23T17:26:54+0700 · milestone: green+verify · last-green: 103 tests pass across stageRollout/runtimeConfig/runtimeConfigParity/configDocsSync/runtimeConfigCompactDefault; both configs carry identical routing block · files: template_project/ukit/storage/config.json, .ukit/storage/config.json, docs/pstack/MIGRATION_ROLLBACK.md, tests/manifest/stageRollout.test.js, tests/core/runtimeConfig.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | shipped config carries shadow | `template_project/ukit/storage/config.json` → `routing.{rigor,fastPath,escalation}.stage === 'shadow'` AND `routing.routeSchema.stage === 'off'` | real file |
| 2 | happy | repo's own config matches | `.ukit/storage/config.json` `routing` block deep-equals the shipped `routing` block | real file |
| 3 | happy | code defaults stay off | `buildDefaultRuntimeConfig().routing.{rigor,fastPath,escalation,routeSchema}.stage === 'off'` | `src/core/runtimeConfig.js` |
| 4 | happy | validator accepts the flipped config | `validateRuntimeConfig` on the shipped config → no `routing.*` errors | real file |
| 5 | edge (rollback) | deleting the `routing` block reverts to off | `readMergedRuntimeConfig`-equivalent merge of `{}` over defaults → all stages `off` (assert via `buildDefaultRuntimeConfig` merge or `resolveRouteStage(null, key) === 'off'`) | in-memory |
| 6 | edge (malformed) | `stage: 'loud'` in a user config | `resolveRouteStage` → `'off'`; `validateRuntimeConfig` reports the invalid value (existing behavior — regression-pinned here) | in-memory config object |

## Test Files

- `tests/manifest/stageRollout.test.js` — cases 1, 2, 4 (new file; path convention: manifest/settings targets → `tests/manifest/`).
- `tests/core/runtimeConfig.test.js` — cases 3, 5, 6 (extend existing file; tests-map selection for `src/core/runtimeConfig.js`).

## Verification Commands

```bash
yarn vitest run tests/manifest/stageRollout.test.js tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js tests/consistency/configDocsSync.test.js tests/core/runtimeConfigCompactDefault.test.js
node -e "const c=require('./template_project/ukit/storage/config.json'); console.log(JSON.stringify(c.routing))"
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Both config files carry the same `routing` block: three keys `shadow`, `routeSchema` `off`.
- [ ] `buildDefaultRuntimeConfig()` unchanged (`off` everywhere) — rollback = delete key.
- [ ] `MIGRATION_ROLLBACK.md` named-keys table updated.
- [ ] Không regression ở suite liên quan (runtimeConfig*, parity, configDocsSync).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-003 (flipping to `shadow` before shadow suppresses Stop-gate enforcement would silently activate the `verification-evidence` demand — an accidental canary)

## Interfaces

- Consumes: `riskEscalation.stage` stamped by TASK-003 — the ledger must already skip enforcement on `stage:'shadow'` before these keys roll.
- Produces: `(none)` — config/docs only.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all tiers to devin/swe-2; no smart-tier model available on this host

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Rollout lever is the shipped config, not `buildDefaultRuntimeConfig` — code floor
stays `off` so deleting the key is a free rollback (SPEC §14). `routeSchema` is
deliberately excluded: C48 names rigor/fastPath/escalation; routeSchema is the
M01.1 additive-fields gate and a separate rollout decision. Verified during
planning: no existing test asserts shipped `routing.*` values
(runtimeConfigParity covers subagents/codeIntel; configDocsSync covers handoff;
runtimeConfigCompactDefault covers compact) — executor re-verifies via the
Verification Commands.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:ExT004 (feature-implementer)
- RED_OUTPUT: |
  FAIL tests/manifest/stageRollout.test.js > ships rigor/fastPath/escalation at "shadow" with routeSchema still "off"
    Expected: "shadow" / Received: "off" (routing.rigor.stage)
  FAIL tests/manifest/stageRollout.test.js > keeps the repo's own install config routing block identical to the shipped block
    installConfig.routing { rigor/fastPath/escalation: "shadow" } ≠ shippedConfig.routing { all "off" }
  Test Files 1 failed (1) — Tests 2 failed | 1 passed (3)
  (runtimeConfig.test.js additions passed on first run — regression pins of existing behavior, per task §Test Files)

STATUS: DONE
SUMMARY: Flipped `routing.rigor`/`routing.fastPath`/`routing.escalation` to `"shadow"` in the shipped config (`routeSchema` stays `"off"`); added the identical `routing` block to `.ukit/storage/config.json` (previously absent); updated the MIGRATION_ROLLBACK.md named-keys table to `"shadow"` shipped defaults with a note that the code floor stays `"off"` and rollback is `stage:"off"` or key removal. `buildDefaultRuntimeConfig` untouched.
TEST_PLAN_FOLLOWED: task §Test Cases — cases 1, 2, 4 in new tests/manifest/stageRollout.test.js; cases 3, 5, 6 appended to tests/core/runtimeConfig.test.js as describe 'routing.* rollout floor (C48 TASK-004)'.
FILES_CHANGED:
  - template_project/ukit/storage/config.json: routing.rigor/fastPath/escalation stage off → shadow; routeSchema stays off
  - .ukit/storage/config.json: added routing block (routeSchema off; rigor/fastPath/escalation shadow) — gitignored install config, updated in main checkout and copied into worktree
  - docs/pstack/MIGRATION_ROLLBACK.md: named-keys table → "Shipped default" column, three rows at "shadow"; added code-floor/rollback note
  - tests/manifest/stageRollout.test.js: new — cases 1, 2, 4
  - tests/core/runtimeConfig.test.js: new describe 'routing.* rollout floor (C48 TASK-004)' — cases 3, 5, 6; added resolveRouteStage import from src/index/taskRouting.js
TESTS_ADDED:
  - tests/manifest/stageRollout.test.js: shipped config carries shadow; repo's own config matches; validator accepts the flipped config
  - tests/core/runtimeConfig.test.js: code defaults stay off; deleting routing block reverts to off; malformed stage resolves off + validator reports
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/manifest/stageRollout.test.js tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js tests/consistency/configDocsSync.test.js tests/core/runtimeConfigCompactDefault.test.js
  result: 103 pass / 0 fail (5 files)
  output_excerpt: |
    ✓ tests/consistency/configDocsSync.test.js (24 tests)
    ✓ tests/core/runtimeConfigCompactDefault.test.js (7 tests)
    ✓ tests/consistency/runtimeConfigParity.test.js (3 tests)
    ✓ tests/core/runtimeConfig.test.js (66 tests)
    ✓ tests/manifest/stageRollout.test.js (3 tests)
    Test Files  5 passed (5) — Tests  103 passed (103)
  command: node -e "const c=require('./template_project/ukit/storage/config.json'); console.log(JSON.stringify(c.routing))"
  result: {"routeSchema":{"stage":"off"},"rigor":{"stage":"shadow"},"fastPath":{"stage":"shadow"},"escalation":{"stage":"shadow"}}
ISSUES: Worktree lacked gitignored dev mirrors (.ukit/storage/config.json, root CLAUDE.md/AGENTS.md) — copied from main checkout so file-dependent tests run; .ukit/storage/config.json is a declared target so the copy carries the new routing block. TASK-003 dependency verified present in worktree (execution-ledger.mjs stage!=='shadow' guard at line ~1640) before flipping.
HANDOFF_TO_REVIEWER: yes — status set to pending_review; per handoff contract the reviewer is a separate session/model.
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2 (configured: unic-smart — gateway binds all tiers to devin/swe-2 per task Model-Tier Guard Override)
EXECUTOR_MODEL: devin/swe-2 (self-reported; unverified — same-model refusal waived by orchestrator directive for this batch)
VERIFICATION_RERUN:
  command: yarn vitest run tests/manifest/stageRollout.test.js tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js tests/consistency/configDocsSync.test.js tests/core/runtimeConfigCompactDefault.test.js
  result: 208 pass / 0 fail (5 files); plus shipped-config consumers executionContractSync+mappingFingerprint+c35UnattendedMap 55 pass, config-orchestration.mjs OK
TEST_PLAN_COVERAGE: all-followed — cases 1,2,4 in stageRollout.test.js; cases 3,5,6 in runtimeConfig.test.js; RED_OUTPUT contains real assertion failures
FINDINGS:
  critical: none
  important: none
  minor:
    - file: tests/manifest/stageRollout.test.js:19 — reads gitignored .ukit/storage/config.json unconditionally; consistent with existing convention (configDocsSync.test.js:44, runtimeConfigCompactDefault.test.js:10), no action needed
NEXT_STATUS_FOR_INDEX: approved
NOTES: Executor-model-unverified flag per batch directive. TASK-003 dependency confirmed live: execution-ledger.mjs:1640 skips verification-evidence demand when stamped stage==='shadow', so the flip activates advisory fields only, not enforcement. Executor's 103-test count vs 208 here reflects worktree staleness (configDocsSync grew), not a failure.
