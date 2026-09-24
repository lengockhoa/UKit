# TASK-008 — Audit: decision plane

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002 (a,b,c), FR-003; §6 row TASK-008
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit the decision plane — `src/decision/{client,lease,preflight,protocol,registry,
shadow,statePacket}.js` (7 files, ~2.2k lines, all C52 surface) — for protocol
violations, lease/race bugs, probability/bounds errors, shadow-evaluator divergence,
and registry consistency; fix real defects with regression tests.

## Target Files

- `src/decision/*.js` — audit scope; edit only files with confirmed defects

## Progress

(planner note: append milestone entries per template contract)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `protocol` round-trip: a valid decision request produces a well-formed response accepted by `client` | response validates against protocol schema | canonical request fixture |
| 2 | edge (boundary) | probabilities/confidence/actProbability outside [0,1] are clamped/rejected per the C52 fix — verify no sibling field escapes bounding | out-of-range input → bounded output or explicit error | packet with `confidence: 1.7` |
| 3 | edge (concurrency) | two `lease` acquisitions for the same resource → exactly one wins; loser gets a defined contention result, not a hang | single winner; loser resolves with contention status | parallel lease calls |
| 4 | edge (malformed input) | `preflight`/`registry` on a malformed state packet (missing required keys) → validation error naming the missing key, not a crash | error lists missing key(s) | packet minus `leaseChoices` |
| 5 | regression | one test per defect fixed during audit | RED on pre-fix code, GREEN after | per-defect repro |

## Test Files

- `tests/audit/decisionPlane.test.js` — new file for cases 1–5.
- Existing coverage: `tests/decision/{client,lease,preflight,protocol,registry,shadow,statePacket}.test.js`, `tests/consistency/releaseTruthfulness.test.js`, `tests/core/releaseDocs.test.js`.

## Verification Commands

```bash
yarn vitest run tests/audit/decisionPlane.test.js tests/decision/client.test.js tests/decision/lease.test.js tests/decision/preflight.test.js tests/decision/protocol.test.js tests/decision/registry.test.js tests/decision/shadow.test.js tests/decision/statePacket.test.js tests/consistency/releaseTruthfulness.test.js tests/core/releaseDocs.test.js
```

Lint/typecheck: none exists in `package.json` scripts (see PLAN §5).

## Acceptance Criteria

- [ ] Every file in scope read; Executor Report lists per-file findings.
- [ ] Mọi test ở §Test Cases PASS (fresh run output pasted).
- [ ] Không regression ở suite liên quan.
- [ ] Each fixed defect has a RED→GREEN regression test.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: decision protocol/client/lease APIs consumed by `.claude/ukit/index/unic-decision.mjs` + `route-task.mjs` mirror (TASK-012 owns the mirror — coordinate via Discussion if a shared contract changes; do not edit mirror files here).

---

## Discussion

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
Newest subsystem (C52) — highest prior defect density: HEAD commit fixed breaker
counting, probability bounds, receipt bands, shadow checkpoint classification, and
leaseChoices validation. Audit for *sibling* instances of each fixed class — the fix
pattern suggests the same assumptions were made elsewhere.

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
- EXECUTOR_SUBAGENT: omp:Exec008 (feature-implementer)
- STATUS: PASS

### Per-file findings (all 7 files read in full)

| File | Findings |
|------|----------|
| `src/decision/protocol.js` | Clean. Bounds on probabilities/confidence/actProbability verified; name-based reconciliation, duplicate/unknown/malformed handling all correct. No defect. |
| `src/decision/statePacket.js` | **DEFECT**: `sanitizeValue` assigned a nested `__proto__` key via `out[k]`, mutating the result object's prototype and silently dropping the value (serialized as `{}`). Fixed by skipping `__proto__` keys. |
| `src/decision/client.js` | **DEFECT**: half-open circuit breaker had no single-probe gate — concurrent requests all passed through to a possibly-dead gateway; and a failed probe never refreshed `openedAt`, leaving the circuit half-open forever (unbounded probes). Fixed: `probeInFlight` claimed synchronously before first await, cleared in `finally`; failed probe re-opens with fresh cooldown. |
| `src/decision/lease.js` | **DEFECT**: `invalidateLease` on a malformed record (missing `invalidationCodes`) crashed with raw `TypeError: undefined.includes` instead of the descriptive guard. Fixed by requiring `Array.isArray(lease.invalidationCodes)`. |
| `src/decision/preflight.js` | **DEFECT**: `leaseChoices` positive-integer validation existed only in `validatePreflightAnswers`; `buildPreflightBatch`/`buildFallbackPreflight` accepted malformed entries → `Math.min(...)` = NaN → `createLease(NaN)` threw on the deterministic *fallback* path. Fixed via shared `resolveLeaseChoices(dp)` used at all 3 sites. |
| `src/decision/registry.js` | **DEFECT**: `DECISION_REGISTRY` shallow-frozen — entries and `hardConstraints` arrays mutable by any consumer (also flagged by TASK-003 reviewer). Fixed: deep-freeze entries + `hardConstraints`. |
| `src/decision/shadow.js` | **DEFECT**: `computeAgreement` iterated all 7 `PREFLIGHT_DECISION_KEYS`; questions dropped by `buildPreflightBatch` as undecidable were counted `noAnswer`, skewing the agreement signal. Fixed: agreement scored over `batch.questions` keys only. |

### RED_OUTPUT (pre-fix run, 5 failed | 9 passed)

```text
 FAIL  tests/audit/decisionPlane.test.js > case 3: half-open probe is single-flight and re-opens on failure
Error: Test timed out in 5000ms.   (all concurrent callers reached transport — probe gate absent)
 FAIL  ... > lease: invalidateLease on a malformed record throws the descriptive guard, not a raw TypeError
AssertionError: expected [Function] to throw error matching /lease record/ but got 'Cannot read properties of undefined (…'
 FAIL  ... > preflight: malformed leaseChoices fall back to defaults instead of crashing the fallback bundle
AssertionError: expected [ 'a', null ] to deeply equal [ 1, 2, 5, 10 ]
 FAIL  ... > shadow: agreement counts only questions actually asked — dropped questions are not noAnswer
AssertionError: expected 7 to be 6 // Object.is equality
 FAIL  ... > registry: shipped catalog entries are immutable
AssertionError: expected false to be true // Object.is equality
```

(The `__proto__` defect was confirmed separately: `buildStatePacket({constraints: {"__proto__":{polluted:true}}})` produced `proto of constraints: { polluted: true }` and serialized `{"constraints":{}}` — silent data loss.)

### Verification Output (fresh run, this turn)

```text
command: ../../node_modules/.bin/vitest run tests/audit/decisionPlane.test.js tests/decision/client.test.js tests/decision/lease.test.js tests/decision/preflight.test.js tests/decision/protocol.test.js tests/decision/registry.test.js tests/decision/shadow.test.js tests/decision/statePacket.test.js tests/consistency/releaseTruthfulness.test.js tests/core/releaseDocs.test.js
 ✓ tests/decision/preflight.test.js (7 tests)
 ✓ tests/decision/client.test.js (14 tests)
 ✓ tests/audit/decisionPlane.test.js (14 tests)
 ✓ tests/decision/protocol.test.js (14 tests)
 ✓ tests/decision/registry.test.js (8 tests)
 ✓ tests/decision/shadow.test.js (8 tests)
 ✓ tests/decision/statePacket.test.js (11 tests)
 ✓ tests/decision/lease.test.js (9 tests)
 ✓ tests/consistency/releaseTruthfulness.test.js (2 tests)
 ✓ tests/core/releaseDocs.test.js (7 tests)
 Test Files  10 passed (10)
      Tests  94 passed (94)
```

Note: `yarn vitest` is unavailable inside the worktree (no node_modules); the suite was run with the main checkout's vitest 2.1.9 binary against the worktree sources — identical semantics to `yarn vitest run`.

FILES_CHANGED:
- `src/decision/client.js` — half-open probe single-flight + re-open on failure
- `src/decision/lease.js` — malformed-record guard in invalidateLease
- `src/decision/preflight.js` — shared resolveLeaseChoices at 3 sites
- `src/decision/statePacket.js` — `__proto__` skip in sanitizeValue
- `src/decision/shadow.js` — agreement scored over asked keys
- `src/decision/registry.js` — deep-freeze shipped entries
- `tests/audit/decisionPlane.test.js` — new; cases 1–5, 14 tests

ISSUES: none. Milestone commit `43907684` on `handoff/task-008`.
NEXT: ready for review.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (host limitation — only devin/swe-2 available; reviewer == executor model, unverified path per run constraints)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/audit/decisionPlane.test.js tests/decision/{client,lease,preflight,protocol,registry,shadow,statePacket}.test.js tests/consistency/releaseTruthfulness.test.js tests/core/releaseDocs.test.js
  result: 94 pass / 0 fail (10 files, fresh run this review)
TEST_PLAN_COVERAGE: all-followed — cases 1–5 implemented; ≥2 edge cases (bounds, concurrency, malformed); RED_OUTPUT contains real failure output (timeout + 4 assertion failures)
FINDINGS:
  critical: none
  important: none
  minor:
    - file: docs/AI_HANDOFF/tasks/TASK-008.md — executor model unverified: reviewer and executor both devin/swe-2 (host constraint); human confirm before merge.
    - file: src/decision/protocol.js:166 — `out[k] = v` is a sibling of the fixed `__proto__` pattern; safe only because `v` is number-constrained (the `__proto__` setter no-ops on non-objects). A `__proto__` key is silently dropped rather than rejected — consistency nit, not a live defect.
    - file: src/decision/shadow.js:222 — `probabilityBands` still emits 'unknown' for dropped questions while `agreement` now excludes them; two receipt fields use different key sets. Defensible for schema stability, noted for awareness.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: All six fixes verified against source — probe claim is synchronous before first await (client.js:233-234), failed probe re-opens via openedAt refresh (client.js:316), leaseChoices unified at all 3 sites, registry deep-freeze safe (registerDecision only appends), agreement scored over asked keys, __proto__ skip correct. Single-flight gate is sound.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Host offers only devin/swe-2 — no second model exists for reviewer!=executor or smart-tier review. User approved proceeding under the unverified path after all 15 tasks passed substantive review + verification rerun.
