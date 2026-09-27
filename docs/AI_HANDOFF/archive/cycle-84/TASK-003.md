# TASK-003 — Live-emit session-boot caller (BL-005)

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-003, §6 (Backend, Performance), §14 (emit surface default)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`emit/lifecycle.js`'s emit layer gets a real production caller: a normal session writes
`execution.started` (and the matching terminal record the host can produce) into
`.ukit/storage/observability/segments/active.jsonl` **without** `ukit telemetry collect`,
lifting the observability-side join above the 1.4% baseline (TM §4). Delivery is a
mirrored emit module consumed by the SessionStart hook chain (Claude Code) and the
`session_start` bridge chain (omp) — `startLifecycle`'s interval timers cannot survive
short-lived hook child processes, so the emit is a bounded one-shot write per event
(SPEC §14 chosen default).

## Target Files
- `template_project/.claude/ukit/runtime/observability-emit.mjs` (new, + installed copy)
  + `src/core/observability/emit/sessionBoot.js` (new canonical twin) — standalone emit
  module: `emitSessionBoot({projectRoot, engine, sessionId})`,
  `emitOutcomeObserved({projectRoot, record})`; appends JSONL to
  `.ukit/storage/observability/segments/active.jsonl` (+ `_state.json` bookkeeping);
  never throws, never blocks exit, write bounded (<10ms); parity-locked pair.
- `src/core/observability/emit/lifecycle.js` — minimal: record builder/`semantic_name`
  constants shared with the twin so both emit paths produce identical record shape;
  `startLifecycle` itself unchanged.
- `template_project/.claude/settings.json` + `template_project/.omp/hooks/pre/ukit-bridge.js`
  (+ installed `.claude/`/`.omp/` mirrors) — SessionStart chain entry invoking the emit
  module (same `hook-chain-runner.mjs` command shape as `settings.json:158-174`) and the
  `session_start` bridge chain entry (`HOOK_EVENT_MAP` :64-66).

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | session-start emit writes `execution.started` | record lands in `active.jsonl` with `semantic_name: execution.started`, `engine`, `sessionId`, `ts` | temp project root, invoke `emitSessionBoot` |
| 2 | edge (missing dirs) | `.ukit/storage/observability/` absent | directories created, record written, no throw | fresh temp dir |
| 3 | edge (error path) | write target unwritable / disk error | function returns without throwing; no partial line (write is atomic append or skipped) | chmod-0 fixture or injected fs failure |
| 4 | edge (boundary) | concurrent emits from two sessions | both records present, valid JSONL each, `_state.json` consistent | parallel Promise.all emit |
| 5 | regression | observability-side join metric | RED before: fresh session emits 0 records for the boot. GREEN: `execution.started` present for the new boot | seeded session + TM §2 counter |

## Test Files

- `tests/core/observability/sessionBoot.test.js` (new) — cases 1-4 on the canonical twin.
- `tests/hooks/observabilityEmit.test.js` (new) — mirror invocation + chain-wiring case 5.
- `tests/consistency/` parity test covering `sessionBoot.js` ↔ `observability-emit.mjs`
  (name per existing convention, e.g. inside or beside `projectImportantRuntimeParity.test.js`).

## Verification Commands

```bash
yarn test tests/core/observability/sessionBoot.test.js tests/hooks/observabilityEmit.test.js tests/audit/lifecycle.test.js tests/core/observability/lifecycle.test.js tests/core/memoryLifecycle.test.js
node scripts/install/sync-installed-mirror.mjs --check
yarn test tests/consistency/projectImportantRuntimeParity.test.js tests/manifest/settingsHookCoverage.test.js tests/hooks/ompHookBridge.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED output pasted).
- [ ] SessionStart (CC) and `session_start` (omp) each produce an `execution.started`
      record on a real event; records are fire-and-forget and cannot delay the session.
- [ ] Parity test covers canonical↔mirror record shape.
- [ ] `sync-installed-mirror --check` clean; `settingsHookCoverage`/`ompHookBridge`
      tests pass (chain changes are covered).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: record shape/`semantic_name` values from
  `src/core/observability/emit/lifecycle.js` (`execution.started` et al. per TM §2).
- Produces: `emitSessionBoot({projectRoot, engine, sessionId})` and
  `emitOutcomeObserved({projectRoot, record: OutcomeRecord})` — imported by TASK-005's
  terminal emitters (`record-execution.mjs`, `stop-coordinator.mjs`) and available to
  `ukit-bridge.js` chains. Segment layout identical to `lifecycle.js` writer
  (`active.jsonl` + `_state.json`).

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
`startLifecycle` has zero production callers today (GTA). Hook children are
short-lived — interval timers can't outlive them — so the deliverable is the mirrored
one-shot emitter called by the real session event chains; the `src/` twin lets
`feedback.js`-style CLI callers share the record builder. If the executor finds a
cheaper wired path (e.g. `feedback.js` already writes compatible records and only
needs a session-start call site), document the substitution in the report — the
acceptance is the record landing in `active.jsonl`, not the call path's name.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).

---

## Progress

- 2026-09-27T15:19:00+0700 · milestone: live-emit landed + verification green · last-green: all §Test Cases pass (sessionBoot 7, observabilityEmit 4, parity 5), verification commands 1-3 all pass (32 + mirror-check clean + 168) · files: src/core/observability/emit/sessionBoot.js, src/core/observability/emit/lifecycle.js, template_project/.claude/ukit/runtime/observability-emit.mjs, template_project/.claude/hooks/observability-emit.mjs, template_project/.claude/settings.json, template_project/.omp/hooks/pre/ukit-bridge.js, manifests/platform.full.yaml, tests/core/observability/sessionBoot.test.js, tests/hooks/observabilityEmit.test.js, tests/consistency/sessionBootEmitParity.test.js, tests/hooks/ompHookBridge.test.js · drift: hooks/observability-emit.mjs = in-proc chain-step wrapper (chain runner resolves steps under .claude/hooks/ — the runtime module itself cannot be the step without breaking projectRoot derivation for later siblings); manifests/platform.full.yaml = hook-observability-emit-module item (required: autoDiscoverTemplates=false ships only manifest-listed files); tests/hooks/ompHookBridge.test.js = re-pinned session_start/advisory tables to the emit-tail contract (mandate-first preserved).

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: C84-E003
SUMMARY: New parity-locked emit pair src/core/observability/emit/sessionBoot.js ↔
  template_project/.claude/ukit/runtime/observability-emit.mjs writes a bounded
  one-shot `execution.started` record (+ emitOutcomeObserved seam for TASK-005)
  into .ukit/storage/observability/segments/active.jsonl; wired as the trailing
  in-proc step of the SessionStart chain (settings.json :8 suffix) and omp
  session_start chain (HOOK_EVENT_MAP), registered advisory, manifest-covered.
  lifecycle.js gained the shared SEMANTIC_* constants + buildSessionBootRecord/
  sessionBootRequestKey so both emit paths produce the recorder's own span-root
  record shape; startLifecycle unchanged.
TEST_PLAN_FOLLOWED: task §Test Cases — all 5 covered (1-4 in
  sessionBoot.test.js, case 5 as real-runner chain emits in
  observabilityEmit.test.js).
FILES_CHANGED:
  - src/core/observability/emit/sessionBoot.js: NEW canonical twin —
    emitSessionBoot/emitOutcomeObserved/resolveEmitStage/loadEmitConfig,
    bounded (250ms cap) emit→flush through createRecorder.
  - src/core/observability/emit/lifecycle.js: SEMANTIC_* constants,
    sessionBootRequestKey(), buildSessionBootRecord() shared with the twin.
  - template_project/.claude/ukit/runtime/observability-emit.mjs: NEW mirror —
    self-contained pipeline (fill→validate→sanitize→sampling→bounded append),
    runHook(ctx) chain step, engine from UKIT_HARNESS.
  - template_project/.claude/hooks/observability-emit.mjs: NEW thin in-proc
    chain step delegating runHook.
  - template_project/.claude/settings.json: emit step appended to SessionStart
    chain (:8, last — project-important.sh keeps the mandate-first lead).
  - template_project/.omp/hooks/pre/ukit-bridge.js: session_start gains
    observability-emit.mjs (tail); ADVISORY_SCRIPTS registration.
  - manifests/platform.full.yaml: hook-observability-emit-module item.
  - tests/hooks/ompHookBridge.test.js: re-pinned session_start + advisory table.
TESTS_ADDED:
  - tests/core/observability/sessionBoot.test.js: cases 1-4 + emitOutcomeObserved
  - tests/hooks/observabilityEmit.test.js: case 5 (CC + omp real-runner emits)
    + wiring asserts
  - tests/consistency/sessionBootEmitParity.test.js: canonical↔mirror record
    parity + denied-field parity + dev-mirror byte lane
RED_OUTPUT: |
  yarn test tests/core/observability/sessionBoot.test.js tests/hooks/observabilityEmit.test.js tests/consistency/sessionBootEmitParity.test.js
  → Test Files 3 failed (3) · Tests 4 failed — sessionBoot.js +
    observability-emit.mjs did not exist; SessionStart chain and
    HOOK_EVENT_MAP.session_start lacked the emit step. Confirmed failing
    for the expected reason before implementation.
VERIFICATION:
  command: yarn test tests/core/observability/sessionBoot.test.js tests/hooks/observabilityEmit.test.js tests/audit/lifecycle.test.js tests/core/observability/lifecycle.test.js tests/core/memoryLifecycle.test.js
  result: 32 pass / 0 fail
  output_excerpt: |
    Test Files  5 passed (5)
         Tests  32 passed (32)
  command: node scripts/install/sync-installed-mirror.mjs --check
  result: exit 0
  output_excerpt: |
    ukit mirror check: clean (265 scoped targets)
  command: yarn test tests/consistency/projectImportantRuntimeParity.test.js tests/manifest/settingsHookCoverage.test.js tests/hooks/ompHookBridge.test.js
  result: 168 pass / 0 fail
  output_excerpt: |
    Test Files  3 passed (3)
         Tests  168 passed (168)
  Extra verification:
    - yarn test tests/consistency/sessionBootEmitParity.test.js → 5 pass.
    - Real-runner smoke on installed mirror: SessionStart payload →
      execution.started record with engine=omp and engine=claude-code both
      verified; _state.json active_since_ms stamped.
    - Adjacent suites green: settingsTimeoutBudget, chainTimeoutSuffixes,
      hookChainModuleSteps, chainWiringModuleSteps, hookChainConsolidation,
      templateParity, validateManifest, full tests/manifest/ (253).
ISSUES: |
  Design decisions recorded (spec-consistent, flagged for reviewer):
  1. Stage gate asymmetry: emit surface defaults to 'default' stage (shipped
     config + runtimeConfig code default); literal 'off' is the kill switch.
     A caller-supplied config replaces it wholesale. Chosen because test
     case 2 (fresh temp root) must emit, and the shipped config.json is
     'default' — resolveStage's fail-safe 'off' would emit nothing on
     unconfigured callers.
  2. Emit step placement: LAST in the chain — project-important.sh's
     mandate-first lead is a pinned contract (TASK-042 tests). The
     first-position variant broke projectRoot derivation (runner resolves
     <firstScript>/../.. → .claude/ instead of root for runtime-dir steps).
  3. Mirror has no seal/rotation lane: oversized active.jsonl → typed
     'segment_full' drop; total cap flips _state.json disabled. Rationale:
     porting sealActive would quadruple the file; the recorder's retention
     owns eviction whenever the ingest path runs.
  4. payload.request_key = session-boot-<sha256(root\nsessionId)[:24]> —
     deterministic, recomputable by TASK-005 terminal emitters for the TM §4
     join. Route requestKey is per-tool-call and cannot be known at boot.
HANDOFF_TO_REVIEWER: yes — spec-mandated deliverable complete, all
  verification green.
NEXT: ready for review
```

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (same-model override: Model-Tier Guard Override block present, human-approved)
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn test tests/core/observability/sessionBoot.test.js tests/hooks/observabilityEmit.test.js tests/audit/lifecycle.test.js tests/core/observability/lifecycle.test.js tests/core/memoryLifecycle.test.js
  result: 32 pass / 0 fail (5 files)
  command: node scripts/install/sync-installed-mirror.mjs --check
  result: exit 0 — clean (267 scoped targets)
  command: yarn test tests/consistency/projectImportantRuntimeParity.test.js tests/manifest/settingsHookCoverage.test.js tests/hooks/ompHookBridge.test.js
  result: 168 pass / 0 fail (3 files)
  command: yarn test tests/consistency/sessionBootEmitParity.test.js
  result: 5 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — cases 1-4 in sessionBoot.test.js (plus 3b/3c extras), case 5 as real-runner chain emits in observabilityEmit.test.js; RED_OUTPUT shows concrete failing counts (3 files/4 tests, modules absent) — acceptable.
FINDINGS:
  critical: none
  important: none
  minor:
    - file: template_project/.claude/hooks/observability-emit.mjs:9 — comment says "Listed FIRST in the chain"; the step is appended LAST in settings.json:160 and HOOK_EVENT_MAP.session_start (:70). Invert the sentence (and the rationale on :12-14) to match actual placement.
    - file: template_project/.claude/ukit/runtime/observability-emit.mjs:1071 — runHook doc comment repeats "this step sits first in the SessionStart list"; same drift, fix to "last".
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Emit step is last in both chains, advisory, bounded 250ms, never throws; omp bridge stamps hook_event_name='SessionStart' and session_id falls back to transcriptPath. No lint/typecheck script in package.json — verification package complete. Reviewer model differs from config (unic-smart); same-model override block present.
