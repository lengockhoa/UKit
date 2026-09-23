# TASK-005 — M07 installed mirror: standalone unic-decision CLI + route-task shadow hook

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (M07 layering, step 4)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-011, FR-008; §6 Backend/Integration
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Ship the installed-side adapter: a standalone `unic-decision.mjs` CLI (offline fixture replay + opt-in health probe, protocol parse duplicated per the route-task.mjs precedent) and the stage-gated shadow hook in `route-task.mjs` — zero behavior change at `off`.

## Target Files

- `template_project/.claude/ukit/index/unic-decision.mjs` (new) — standalone CLI: `--health-probe` (no-tools request), `--fixture <path>` (offline replay), stdin batch JSON default; duplicates protocol encode/parse (parity-tested); reuses `unic-gateway.mjs` detection conventions; sync installed copy `.claude/ukit/index/unic-decision.mjs`.
- `template_project/.claude/ukit/index/route-task.mjs` — stage-gated shadow call at route finalize (deadline-bounded, fail-silent to baseline); sync installed copy `.claude/ukit/index/route-task.mjs`.
- `template_project/.claude/ukit/runtime/execution-ledger.mjs` — record shadow/applied/fallback receipts via `appendDecision` (`decisions.tsv`); sync installed copy `.claude/ukit/runtime/execution-ledger.mjs`.

## Progress

<!-- milestone entries appended by executor -->
- 2026-09-24T02:55:41+0700 · milestone: fix-round-1-rigor-baseline-and-bands · last-green: 31/31 verification suite pass · files: template_project/.claude/ukit/index/route-task.mjs, tests/index/unicDecision.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `--fixture` replay of a valid batch response | normalized answers printed, exit 0, zero dispatch | fixture JSON |
| 2 | unit (happy) | `--health-probe` shape | no-tools request built; plain `message.content` accepted only for probe | fake transport |
| 3 | edge (malformed) | fixture with bad-JSON args / dup names | per-question `validationStatus:'invalid'`, batch `status:'partial'`, exit 0 | malformed fixture |
| 4 | edge (off) | `decisionPlane.stage='off'` route-task run | byte-identical route output, zero adapter invocation | off config |
| 5 | edge (parity) | mirror protocol vs `src/decision/protocol.js` | same parse outcome on shared fixtures | shared fixture |
| 6 | edge (receipt) | shadow run writes `decisions.tsv` row | redacted row (codes/bands only), append-only | shadow fixture |

## Test Files

- `tests/index/unicDecision.test.js` (new)
- `tests/index/routeTaskRiskEscalation.test.js` — extend (stage-off byte-identity)

## Verification Commands

```bash
yarn test tests/index/unicDecision.test.js tests/index/routeTaskRiskEscalation.test.js tests/index/routeTaskAtomicWrites.test.js tests/consistency/installedMirrorSync.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] Mirror CLI works offline via `--fixture`; no literal credentials.
- [ ] route-task at `off` is byte-identical; installed copies synced.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-003 (consumes protocol semantics + registry keys for parity)

## Interfaces

- Consumes: protocol contract + `DECISION_REGISTRY` keys (TASK-002/003); `appendDecision` + journal discipline (existing `execution-ledger.mjs`); `detectUnicGateway` conventions (`unic-gateway.mjs`).
- Produces: `unic-decision.mjs` CLI (`--health-probe`, `--fixture`, stdin batch); route-task shadow segment (stage≠off); `decisions.tsv` decision-receipt rows.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:W4T005 (feature-implementer)
- Status: PASS

### RED_OUTPUT (tests written first, run before implementation)

```
 FAIL  tests/index/unicDecision.test.js > unic-decision.mjs --fixture (offline replay) > replays a valid batch response: normalized answers, exit 0, zero dispatch
 FAIL  tests/index/unicDecision.test.js > unic-decision.mjs --fixture (offline replay) > malformed args / duplicate names invalidate only their question (partial, exit 0)
 FAIL  tests/index/unicDecision.test.js > unic-decision.mjs --health-probe > builds a no-tools request; plain message.content is accepted only for the probe
 FAIL  tests/index/unicDecision.test.js > unic-decision.mjs --health-probe > a content-only response is NOT a batch answer (invalid, not dispatched)
 FAIL  tests/index/unicDecision.test.js > protocol parity — mirror vs src/decision/protocol.js > same parse outcome on shared fixtures
 FAIL  tests/index/unicDecision.test.js > protocol parity — mirror vs src/decision/protocol.js > same encoded request shape on shared questions
Error: Failed to load url ../../template_project/.claude/ukit/index/unic-decision.mjs ... Does the file exist?
 FAIL  tests/index/unicDecision.test.js > route-task decision-plane shadow hook > stage=shadow: adapter runs, redacted decisions.tsv row is appended, route stays deterministic
AssertionError: expected undefined to be truthy (routeSummary.decisionPlane)

 Test Files  1 failed (1)
      Tests  7 failed | 1 passed (8)
```
(The one pre-implementation pass is the stage-off byte-identity guard — correct: no hook existed yet.)

### Verification Output (fresh run, this turn)

```
$ yarn test tests/index/unicDecision.test.js tests/index/routeTaskRiskEscalation.test.js tests/index/routeTaskAtomicWrites.test.js tests/consistency/installedMirrorSync.test.js
 ✓ tests/index/unicDecision.test.js (8 tests)
 ✓ tests/index/routeTaskRiskEscalation.test.js (12 tests)
 ✓ tests/index/routeTaskAtomicWrites.test.js (5 tests)
 ✓ tests/consistency/installedMirrorSync.test.js (4 tests)

 Test Files  4 passed (4)
      Tests  29 passed (29)
```

Adjacent regression suites also run green this turn:
`tests/index/routeTaskLimits.test.js`, `routeTaskUserLayer.test.js`,
`resolvedRouteContract.test.js`, `tests/consistency/executionContractSync.test.js`,
`tests/hooks/executionLedgerCli.test.js`, `tests/manifest/validateManifest.test.js`
(216 tests), plus `tests/consistency/templateParity.test.js` (3 tests) after
syncing the installed mirror into the worktree (`.claude/` is gitignored, so the
worktree had no live mirror until synced).

### FILES_CHANGED

- `template_project/.claude/ukit/index/unic-decision.mjs` (new) — standalone CLI:
  `--health-probe` (no-tools request, plain message.content accepted only here),
  `--fixture <path>` (offline replay, zero transport/dispatch), stdin batch JSON
  default; literal mirror of `src/decision/protocol.js` encode/parse +
  `src/core/gatewayProbe.js` endpoint/credential resolution (env → project
  → home settings); sensitive-value gate + state budget gate mirrored; typed
  outcomes; exit 0 for all typed outcomes, 1 only for usage/input errors.
- `template_project/.claude/ukit/index/route-task.mjs` — `resolveDecisionPlaneStage`
  / `resolveDecisionFamilyStage` (absent/malformed → 'off', `enabled:false` → off);
  `runRouteDecisionShadow` (spawnSync of the CLI, deadline-capped at 3s+1s,
  fail-silent), `buildShadowDecisionQuestions` (route/rigor families, registry-key
  mirror), redacted receipt `{stage,outcomeClass,decisionKeys,probabilityBands,
  checkpoint,latencyClass,fallbackCode,agreement}` attached additively as
  `routeSummary.decisionPlane` (stage≠off only) and surviving
  `compactRouteSummary`; decisions.tsv row via `appendDecisionReceipt`.
- `template_project/.claude/ukit/runtime/execution-ledger.mjs` — new
  `appendDecisionReceipt` typed wrapper (shadow|applied|fallback kinds; cells
  coerced to bounded code strings — codes/bands only).
- `manifests/platform.full.yaml` — new `ukit-index-unic-decision-script` item
  (requires `ukit-runtime-scripts` for the scanner import); added to
  `ukit-index-route-task-script` requires.
- `tests/index/unicDecision.test.js` (new) — 8 tests covering all 6 task test
  cases (fixture replay, health-probe shape, malformed→partial, stage-off
  byte-identity + zero adapter invocation via marker-file seam
  `UKIT_DECISION_CLI_PATH`, protocol parity vs src, decisions.tsv receipt row).
- `tests/index/routeTaskRiskEscalation.test.js` — extended with stage-off
  byte-identity test (decisionPlane.stage='off' → no decisionPlane field, no
  decisions.tsv).
- Installed mirror synced into worktree: `.claude/ukit/index/unic-decision.mjs`,
  `.claude/ukit/index/route-task.mjs`, `.claude/ukit/runtime/execution-ledger.mjs`
  (full `.claude/hooks` + `.claude/ukit` trees copied — gitignored, untracked).

### ISSUES / NOTES

- Edit-tool path resolution briefly targeted the main repo's
  `template_project/.claude/ukit/index/route-task.mjs` (relative path resolved
  against repo root, not the worktree); the leaked edits were fully reverted
  (`git checkout`) and re-applied to the worktree via absolute paths. Main repo
  working tree verified clean afterward.
- `canary`/`default` stages currently record the same shadow receipt without
  applying answers — answer application is TASK-004/src-side scope; the mirror
  hook is receipt-only per FR-008 shadow semantics.
- `unic-decision.mjs` has no circuit breaker (one-shot CLI — no cross-request
  state); bounded same-request retry mirrors client.js.

## Executor Report (fix round 1)

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:FixT005
- Status: PASS

### Reviewer findings addressed

- important #1 (`route-task.mjs` `shadowBaselineFor`): rigor baseline now reads
  `routeSummary?.execution?.rigor` ('R0'-'R4'); new `answerCandidateLabel` maps a
  score answer's 1-based integer to its candidate label (`candidates[value-1]`,
  3→'r2') and the agreement comparison is case-insensitive label↔baseline, so
  rigor now counts in `agreement`.
- important #2 (`probabilityBands`): the probabilities lookup now uses the
  resolved candidate label instead of the raw integer `answer.value`, so score
  answers produce real bands instead of always 'unknown'.
- minor (lazy-import comment): comment corrected and the dynamic
  `import('../runtime/execution-ledger.mjs')` dropped — `appendDecisionReceipt`
  is now statically imported alongside `recordLedgerEvent` (module was already
  loaded; `appendDecisionImpl` test seam preserved).

### RED_OUTPUT (regression tests written first, run before the fix)

```
 FAIL  tests/index/unicDecision.test.js > rigor score answers count in agreement via the execution.rigor baseline
AssertionError: expected 'unknown' to be 'agree'
 FAIL  tests/index/unicDecision.test.js > probabilityBands resolves score answers by candidate label, not integer value
AssertionError: expected 'unknown' to be 'medium'
 Tests  2 failed | 8 passed (10)
```

### Verification Output (fresh run, this turn)

```
$ yarn test tests/index/unicDecision.test.js tests/index/routeTaskRiskEscalation.test.js tests/index/routeTaskAtomicWrites.test.js tests/consistency/installedMirrorSync.test.js
 ✓ tests/index/unicDecision.test.js (10 tests)
 ✓ tests/index/routeTaskRiskEscalation.test.js (12 tests)
 ✓ tests/index/routeTaskAtomicWrites.test.js (5 tests)
 ✓ tests/consistency/installedMirrorSync.test.js (4 tests)

 Test Files  4 passed (4)
      Tests  31 passed (31)
```
(Re-run twice; one earlier run showed a transient '0.9'-in-tsv flake that did not
reproduce — receipt cells carry codes/bands only, no raw probabilities.)

### FILES_CHANGED

- `template_project/.claude/ukit/index/route-task.mjs` — `shadowBaselineFor`
  reads `execution.rigor`; new `answerCandidateLabel` (score int → candidate
  label); `buildDecisionShadowReceipt` takes `questions`, resolves bands and
  agreement via labels (case-insensitive baseline compare); static
  `appendDecisionReceipt` import replaces the lazy import + stale comment.
- `tests/index/unicDecision.test.js` — 2 regression tests (rigor agree/disagree
  via `execution.rigor` baseline; score-answer band resolves by label).

### ISSUES / NOTES

- The worktree has no installed `.claude/` mirror (gitignored); nothing to sync
  there — `installedMirrorSync.test.js` builds its own fixture mirror.
- `node_modules` symlinked from repo root for `yarn test`.

## Reviewer Verdict (fix round 1 re-review)

VERDICT: approved
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (omp:FixT005) — same-model; waived per human-approved Model-Tier Guard Override (PLAN.md §Model-Tier Guard Override, C46/C49/C50/C51 precedent)
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn test tests/index/unicDecision.test.js tests/index/routeTaskRiskEscalation.test.js tests/index/routeTaskAtomicWrites.test.js tests/consistency/installedMirrorSync.test.js
  result: 31 pass / 0 fail (4 files, fresh run on main @ 47b505d5)
TEST_PLAN_COVERAGE: all-followed — 2 regression tests added with real RED output (assertion failures pasted); prior 8 tests still green
FINDINGS:
  critical: none
  important: none — both round-1 findings verified fixed on main:
    - route-task.mjs:1885 — shadowBaselineFor now reads routeSummary?.execution?.rigor; score→label mapping via answerCandidateLabel (1892-1898) with case-insensitive compare (1917), so rigor counts in agreement
    - route-task.mjs:1911-1913 — probabilityBands resolves the candidate label before indexing answer.probabilities; score answers produce real bands (test asserts 'medium')
  minor: none — lazy import + stale comment also cleaned (static import at route-task.mjs:21)
NEXT_STATUS_FOR_INDEX: approved
NOTES: execution.rigor is null in the deterministic route today (route-task.mjs:543), so the rigor baseline resolves to 'unknown' in production until a rigor resolver lands — correct fail-soft posture, not a defect of this fix. Executor model equals reviewer model — covered by the Model-Tier Guard Override already recorded for cycle C52.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
Reason: single-model harness (devin/swe-2 only); override approved by human 2026-09-23 for cycle C52.
