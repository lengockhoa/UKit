# Handoff Plan — C38: AI Freeze Audit remediation

Status: `ready`

## 1. Intent / Goal

Close the residual items from `docs/AI_REPORT/2026-09-20-AI_FREEZE_AUDIT.md`:
verify the C37 OpenCode removal is complete (audit rows are stale — removal
already shipped in 2.7.2), root-cause and heal the `{{compact.autoCompactWindow}}`
literal in live `.omp/config.yml`, add the `orchestration.allowUnsafeEval` opt-in
knob (default false) and render omp `eval` from it, add invariant tests so the
§7 silent-revert class cannot recur, ship a unified `permissionPolicy` compiler
+ extended `ukit doctor`, add a shared no-freeze matrix across claude/omp/codex,
then release (bump + npm publish, same cycle).

P0 user answers (advisor brief — treated as answered): no big opencode removal
cycle; sequential waves, maxParallelAgents=2; `eval` renders `deny` when knob
false; audit is spec source, no re-read needed.

## 2. Scope

- In scope:
  - `src/core/{permissionPolicy.js (new), runtimeConfig.js, ompConfigMerge.js, diffPlan.js, unattendedDoctor.js, runInstallPipeline.js}`, `src/render/buildVariables.js`, `src/cli/commands/doctor.js`
  - `templates/.omp/config.yml`, `templates/.ukit/storage/config.template.json`, `templates/.claude/settings.json` (assertion-only)
  - tests: manifest/core/cli/render suites (new `c38*` files + extensions)
  - docs: WORKLOG, CHANGELOG, CODE_MAP, docs for modes/opt-in
  - release: version bump 2.7.3 + `npm publish`
- Out of scope:
  - OpenCode feature removal (done in C37) — verification only
  - eval subprocess sandboxing (roadmap eval-sandbox)
  - `interactive`/`safe-auto` approval-surface rendering (model in compiler only)
  - codex permission block authoring (report-only)
  - editing the dated audit report itself (record stale rows in task/Discussion)
- Risk surface (shared files — no same-wave edits):
  - `runtimeConfig.js` + `config.template.json` (TASK-003 sole owner)
  - `templates/.omp/config.yml` + `buildVariables.js` (TASK-003; TASK-002 may touch merge only — T003 after T002)
  - `ompConfigMerge.js`/`diffPlan.js`/`src/render/*` (TASK-002 sole owner in W1)
  - `unattendedDoctor.js`/`doctor.js` (TASK-006 sole owner)
  - `permissionPolicy.js` (TASK-005 sole owner)
- **W1 disjoint guard:** TASK-001 is verify-only inside TASK-002-owned paths
  (`src/core/ompConfigMerge.js`, `src/core/diffPlan.js`, `src/render/**`).
  If the opencode inventory finds a residual in those paths, TASK-001 records
  it in its Discussion/Report and defers the edit to W2+ (orchestrator
  reassigns) — it does NOT edit them in-wave. Same guard applies to any
  other wave-mate-owned file.

## 3. Approach

- T001 (W1): run the case-insensitive `opencode` inventory, classify every hit
  keeper-vs-residual, remove residuals **outside T002-owned paths only**
  (W1 guard §2), extend the C37 no-regression test so residual classes fail.
  Record stale audit rows in Discussion. Verification, not re-removal.
- T002 (W1): reproduce the literal persistence (write a failing test first:
  merge/render output containing `{{compact.autoCompactWindow}}`), find the
  mechanism, fix the source (merge/diff detects + repairs known-variable
  literals and reports `unresolvedTokens`), heal live file via real install.
- T003 (W2, after T002): `allowUnsafeEval` schema+template (default false),
  `omp.evalApproval` render variable, `eval` gated in template; merge coerce
  unchanged. Tests for os.remove/shutil.rmtree/subprocess at policy level.
- T004 (W3, after T003): invariant tests for the approval surface — no
  prompt/ask reachable in omp approval map + bash.patterns, claude deny set
  coverage, `approvalMode` pinned. Semantic assertions, not byte-diff.
- T005 (W3, after T003): `permissionPolicy.js` pure compiler — precedence
  hard-deny > protected-guard > host-deny > explicit-allow > mode-fallback;
  three modes × three hosts; throws `UKIT_EPOLICY` on bad input.
- T006 + T007 (W4, parallel, disjoint files): doctor extension + `--permissions`
  + `--json` + 4 FAIL-class exit codes; shared no-freeze matrix consuming the
  compiler as oracle.
- T008 (W5): docs (modes/opt-in), CHANGELOG/WORKLOG/CODE_MAP, bump 2.7.3,
  dry-run + real publish, verify npm parity.

Advisor constraints honored: no hook edits without reproducing test; never
widen allow to silence prompts; shared-core protection for omp/codex kept;
ownership-proof before deleting user artifacts (opencodeSteer keeps it).

## 4. Test Plan (REQUIRED — TDD-style)

| # | Loại | Tên test | File | Expect | Pre-state |
|---|------|----------|------|--------|-----------|
| 1 | regression | opencode inventory: residual outside keeper allowlist fails | `tests/manifest/c38OpencodeResidual.test.js` | residual→FAIL; keepers pass | seeded residual fixture |
| 2 | regression | merge with `{{compact.autoCompactWindow}}` literal in existing → merged has number | `tests/core/ompConfigMerge.test.js` + `tests/manifest/c38RenderedTokens.test.js` | literal replaced + reported | existing file w/ literal |
| 3 | edge | unknown `{{...}}` token in existing → reported, never fabricated | `tests/core/ompConfigMerge.test.js` | listed in `unresolvedTokens` | existing file w/ `{{bogus.x}}` |
| 4 | unit | `allowUnsafeEval` absent → false; `"yes"` → validation error | `tests/core/runtimeConfig.test.js` | default false / named error | config fixtures |
| 5 | unit | eval render: knob false→`deny`, true→`allow`, unreadable config→`deny` | `tests/manifest/c38EvalGate.test.js` | rendered value per knob | runtime config fixtures |
| 6 | invariant | `prompt`/`ask` in omp approval map or patterns → FAIL; claude deny coverage; approvalMode pinned | `tests/manifest/c38ApprovalInvariants.test.js` | RED on seeded revert (§7 class) | template state |
| 7 | unit | policy compiler precedence + 3 modes × 3 hosts + eval posture + UKIT_EPOLICY | `tests/core/permissionPolicy.test.js` | deterministic policy objects | static surfaces |
| 8 | integration | doctor: FAIL on unattended-prompt / deny-loss / eval-mismatch / unrendered-token; SKIP non-omp; `--json` shape | `tests/core/unattendedDoctor.test.js`, `tests/cli/doctorCommand.test.js` | exit 1 per class, 0 clean | seeded projects |
| 9 | matrix | safe→allow; destructive→deny+recovery; unknown-in-unattended→no ask; merge idempotent; zero `{{`; boundary marks | `tests/manifest/c38NoFreezeMatrix.test.js` | all hosts pass shared cases | compiled policy oracle |

## 5. Verification Commands

```bash
yarn test tests/manifest/c38OpencodeResidual.test.js tests/manifest/c38RenderedTokens.test.js tests/manifest/c38EvalGate.test.js tests/manifest/c38ApprovalInvariants.test.js tests/manifest/c38NoFreezeMatrix.test.js
yarn test tests/core/ompConfigMerge.test.js tests/core/permissionPolicy.test.js tests/core/unattendedDoctor.test.js tests/cli/doctorCommand.test.js
yarn test   # wave-boundary regression net (mandatory each wave boundary)
node bin/ukit.js doctor --permissions --json
npm publish --dry-run && npm publish && npm view @ngockhoale/ukit version
```

## 6. Acceptance Criteria

- [ ] All Test Plan rows PASS with fresh output in each task's Executor Report.
- [ ] `rg -i opencode` inventory: 0 residuals; stale audit rows recorded.
- [ ] Live `.omp/config.yml` free of `{{` after real install; eval gated on knob.
- [ ] `ukit doctor --permissions` reports all three hosts; 4 FAIL classes exit 1.
- [ ] No regression: full `yarn test` green at every wave boundary.
- [ ] `npm view @ngockhoale/ukit version` === package.json (2.7.3).

## 7. Task Split

| Task | Wave | Slice |
|------|------|-------|
| TASK-001 | 1 | OpenCode residual verification: rg inventory + classification, remove residuals (verify-only inside T002-owned paths — W1 guard), extend c37 removal test, record stale audit rows |
| TASK-002 | 1 | `{{compact.autoCompactWindow}}` root cause + repair: merge/diff unresolved-token detect+repair, report field, live file heal, no-token test |
| TASK-003 | 2 | `allowUnsafeEval` knob (runtimeConfig + template, default false) + `eval` render gating in omp template + migration never enables |
| TASK-004 | 3 | Approval-surface invariants (§7 class): no prompt/ask reachable, deny coverage, approvalMode pinned |
| TASK-005 | 3 | `permissionPolicy.js` pure compiler: modes × hosts, precedence, eval posture |
| TASK-006 | 4 | Doctor permission report + `--permissions` + `--json` + FAIL-class exit codes |
| TASK-007 | 4 | No-freeze shared semantic matrix across claude/omp/codex (consumes compiler) |
| TASK-008 | 5 | Docs + CHANGELOG/WORKLOG/CODE_MAP + version bump 2.7.3 + npm publish |

Dependencies: T003<-T002 (omp template/merge) · T004<-T003 (eval assertions) ·
T005<-T003 (knob consumed) · T006<-T005 · T007<-T005 · T008<-all.
Waves sequential; W1/W3/W4 pairs have disjoint file sets under the §2 W1
guard (maxParallel=2 honored).

## Planner Report

PLANNER_MODEL: claude-sonnet-4-6 (unic-code lane) — main-session orchestrator
acting as handoff P2 planner, per RUN.md P2 delegation.

PLAN_REVIEW: pending — P2.5 independent plan review per RUN.md `Next:`.
PLAN_REVIEW: Approved by claude-opus (unic-smart) — Round 2, 2026-09-20.
## Plan Review Log

### Round 1 — findings applied

1. Stale `Status: empty` + unfilled template skeleton sat above the real plan
   (file had been reverted mid-write; appended body landed below the skeleton)
   → file rewritten clean; skeleton removed.
2. W1 disjoint-files claim unguarded (T001 residual removals could land in
   T002-owned merge/diff files) → §2 "W1 disjoint guard" added: T001 is
   verify-only inside `src/core/ompConfigMerge.js`, `src/core/diffPlan.js`,
   `src/render/**`; residuals there are recorded + deferred to W2+; guard
   generalized to any wave-mate-owned file. §3 T001 bullet and §7 table
   updated to match.

### Round 2 — 2026-09-20 · claude-opus (unic-smart)
Status: Approved

COMPLETENESS:
  - none — stale `Status: empty` skeleton confirmed removed; head is `Status: ready`.
CONSISTENCY:
  - none — §2 W1 guard, §3 T001 bullet, §7 TASK-001 row all agree; no dangling refs to removed text.
CLARITY:
  - none — guard names exact T002-owned paths + defer-to-W2+ mechanism.
SCOPE:
  - none — guard narrows T001; no scope growth.
YAGNI:
  - none.

NOTES: Both Round 1 findings verified resolved in-file; wave disjointness (W1/W3/W4 ≤2, sequential) and dependency chain still hold.
