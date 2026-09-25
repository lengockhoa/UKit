# TASK-002 — G7: privacy-sanitized runtime support bundle (runtimeSupport.js)

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3 W1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G7-FR03, §4, §5
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

New module `src/core/agentRuntime/runtimeSupport.js`:
`buildRuntimeSupportRecords(dir, opts?)` → per-operation bounded records
(terminal state, event counts, recovery/error codes, durationMs, artifact
digests — **counts/codes/timings/hashes only**) each passed through
`sanitizeForSupport` (observability/privacy/sanitizeForSupport.js):
drop-and-count on rejection, never repair, never bypass. operationIds
pseudonymized per call (bundle-local salted sha256, projector.js:32-34
convention). Raw prompt/evidence/secret content can never appear —
`safePayload` strings are never copied into records.

## Target Files

- `src/core/agentRuntime/runtimeSupport.js` — new module.
- `tests/core/agentRuntime/runtimeSupport.test.js` — new test file.

## Progress

(milestone entries appended by executor per template)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | two-op runtime dir → sanitized record set | each record passes `sanitizeForSupport` (`ok:true`); carries terminal state + counts + codes + digests; no raw strings | tmpdir journals for completed + failed ops |
| 2 | unit | pseudonymization | raw operationId absent from emitted bytes; same salt → same pseudonym; different salt → different | two calls with injected `salt` opt |
| 3 | edge | record that would fail the support gate | dropped + counted in `coverage.rejected_records`; never repaired/passed through | fixture engineered to trip `forbidden_content`/`scanner_flagged` |
| 4 | edge | `safePayload` containing secret-shaped text | emitted records contain zero payload text — only codes/counts; scanner confirms no secret in serialized output | payload with `AKIA...`/token-shaped string |
| 5 | edge | empty/corrupt runtime dir | returns `{records:[], coverage:{...}}` or typed error — never throws raw, never fabricates records | empty tmpdir + journal with corrupt tail |
| 6 | edge | `redaction_version` + bounds | output stamped `REDACTION_VERSION`; oversized record set bounded (max records/bytes cap, drop-and-count) | `REDACTION_VERSION` import; N>cap ops fixture |

## Test Files

- `tests/core/agentRuntime/runtimeSupport.test.js` — all tests above.

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/runtimeSupport.test.js
yarn vitest run tests/core/agentRuntime/ tests/core/observability/   # regression
```

## Acceptance Criteria

- [ ] All §Test Cases PASS (RED→GREEN with real RED_OUTPUT).
- [ ] Every emitted record verifiably passed `sanitizeForSupport`; rejections are drop-and-count only.
- [ ] No raw prompt/evidence/secret/path text in serialized output (scanner assertion).
- [ ] Records are counts/codes/timings/digests only; `safePayload` strings never copied.
- [ ] Pure reader: no writes to journals/runtime storage; config not read inside module.
- [ ] No imports of diagnostics.js; no projector.js edits in this task.

## Dependencies

- (none)

## Interfaces

- Consumes: `readJournal`/`deriveOperationState` (eventStore.js:179/217), `sanitizeForSupport` + `REDACTION_VERSION` (src/core/observability/privacy/), artifact digest refs (artifacts.js).
- Produces: `buildRuntimeSupportRecords(dir, opts?) → Promise<{version, records[], coverage:{read,rejected_records,rejection_reasons{}}, redaction_version}>`. Name relied on by TASK-003 doc and TASK-004 evidence.

---


---

## Executor Report

EXECUTOR_MODEL: devin/swe-2
STATUS: done (pending_review)
FILES: `src/core/agentRuntime/runtimeSupport.js` (new), `tests/core/agentRuntime/runtimeSupport.test.js` (new)

- `buildRuntimeSupportRecords(dir, opts?)` → `{version:'ukit-runtime-support/1', records[], coverage:{read,rejected_records,rejection_reasons{},dropped_records}, redaction_version}`.
- Per-op record: envelope allowlist fields only + `redaction_version` stamp; payload = `status`/`count`/`duration_ms`/`type[{name,count}]`/`error_code[]`/`reason_code[]`/`fingerprint[{name,fingerprint}]` — counts/codes/timings/sha256 digests only.
- operationId + opaque string artifactRefs pseudonymized via bundle-local salted sha256 (`ref-<16hex>`, `opts.salt`); artifact `path` never emitted.
- Every record passed through `sanitizeForSupport`; reject = drop-and-count (`rejection_reasons` keyed by static code). Journal errors (`journal_corrupt`/typed) also drop-and-count; truncated tails read cleanly.
- Caps: `opts.maxRecords`/`opts.maxBytes` drop-and-count into `coverage.dropped_records`.
- RED: all 6 tests failed at import (module missing). GREEN: 6/6 pass.
- VERIFY: `yarn vitest run tests/core/agentRuntime/runtimeSupport.test.js` → 6/6 PASS. Regression `tests/core/agentRuntime/ tests/core/observability/` → 460/461; 1 failure `rollout.test.js > npm pack version parity` is pre-existing on base (reproduced in main repo root, unrelated env/release-parity test).
- Pure reader: no writes, no config reads, no diagnostics.js import, no projector.js edits.


(chưa có comment)

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 — reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52–C68 precedent). Reviewer independently re-ran Verification Commands.

---

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2 (Model-Tier Guard Override applies — same model as executor, standing human-approved per PLAN.md)
VERIFICATION_RERUN:
- `yarn vitest run tests/core/agentRuntime/runtimeSupport.test.js` → 6/6 PASS
- `yarn vitest run tests/core/agentRuntime/ tests/core/observability/` → 473/474; sole failure `rollout.test.js > npm pack version parity` is pre-existing/env release-parity, unrelated.

Review notes (non-blocking):
- Privacy: records are counts/codes/timings/digests only; `safePayload` strings never copied; every record re-gated by `sanitizeForSupport` (drop-and-count, never repaired); operationId + opaque refs pseudonymized via bundle-local salted sha256 (`ref-<16hex>`); artifact `path` never emitted.
- `sp.code`/`sp.resolution`/`sp.to` are copied verbatim into typed code/status fields — spec-sanctioned, and still re-scanned by the gate before emission.
- `err.code` used as a `rejection_reasons` key is content-free (typed fs/store codes); corrupt vs truncated-tail behavior verified by test 5.
- Caps (`maxRecords`/`maxBytes`) drop-and-count into `coverage.dropped_records`; pure reader, no config reads, no diagnostics.js import, no projector.js edits.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C69 precedent). Reviewer independently re-ran Verification Commands.
