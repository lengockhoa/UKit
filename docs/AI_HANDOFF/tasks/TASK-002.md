# TASK-002 — Write guard: scanner extension + guardWritePayload/redactWritePayload (M02-04a)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004, FR-005, FR-006; §10; §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Build the redact/reject engine used by every write entry point: extend the
high-confidence scanner with whole private-key-block and generic-credential
patterns, and add `writeGuard.js` exposing reject-mode (`guardWritePayload`)
and redact-mode (`redactWritePayload`) deep scans over record payloads —
label-only, never leaking matched values.

## Target Files

- `src/core/sensitiveValueScanner.js` — add TOKEN_PATTERNS entries:
  `private-key-block` matching the full multiline
  `-----BEGIN … PRIVATE KEY-----` … `-----END … PRIVATE KEY-----` block
  (`/-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/g`)
  and `generic-credential` matching
  `/(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)\s*[:=]\s*['"]?[A-Za-z0-9/+=_.\-]{16,}/gi`.
  Keep the existing single-line `private key block` BEGIN-marker pattern
  (catches truncated blocks). Return contract unchanged: labels only.
- `src/core/memory/writeGuard.js` (new) — exports
  `guardWritePayload(payload, {config} = {}) → {ok:true} | {ok:false,
  reason:'secret-detected', labels:string[]}` and
  `redactWritePayload(payload, {config} = {}) → {payload, redacted:boolean,
  labels:string[]}`. Deep-scans `payload.text`, every string leaf of
  `payload.meta`, and `payload.evidence[*].locator` (+ `fingerprint`).
  Redact replaces each matched span with `[REDACTED:<label>]` (label from
  the pattern, never the value). Honors `isSensitiveDataGateEnabled(config)`
  (gate off → clean passthrough) and `loadSensitiveAllowlist(config)`
  (sha256 exact-value allowlist). Non-string/non-object input → `{ok:true}`/
  passthrough. Never throws; never returns matched values.
- `template_project/.claude/ukit/runtime/sensitive-value-scanner.mjs` — add
  the same two pattern classes (mirror twin parity; verify against the
  existing consistency test before editing — if the twin's pattern list is
  intentionally a subset, record the deviation in Discussion instead).
- `tests/core/writeGuard.test.js` (new) — guard cases below.
- `tests/core/sensitiveValueScanner.test.js` — add cases for the two new
  patterns.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | guard clean payload `{text, meta:{note}, evidence:[{locator}]}` | `{ok:true}` | synthetic benign strings |
| 2 | edge (secret in meta) | `meta.note` contains `sk-ant-…` | `{ok:false, reason:'secret-detected', labels:['OpenAI/Anthropic-style API key']}`; value not in result | synthetic key-shaped string |
| 3 | edge (private key block) | multiline BEGIN/END PRIVATE KEY block in `text` | detected; redact → `[REDACTED:private-key-block]` spans whole block | synthetic PEM block |
| 4 | edge (generic credential) | `evidence[0].locator` = `api_key=AbCdEfGh12345678` | detected via locator scan; label `generic-credential` | synthetic locator |
| 5 | edge (allowlist + gate) | sha256-allowlisted value; `security.sensitiveDataGate:false` | allowlisted → `{ok:true}`; gate off → `{ok:true}` passthrough | config objects |
| 6 | edge (label-only) | redact payload with 2 different secret classes | result `labels` has both labels; output contains zero matched substrings | synthetic mixed payload |

## Test Files

- `tests/core/writeGuard.test.js` (new) — cases 1–6.
- `tests/core/sensitiveValueScanner.test.js` — new-pattern cases.

## Verification Commands

```bash
yarn vitest run tests/core/writeGuard.test.js tests/core/sensitiveValueScanner.test.js
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: `sensitiveValueScanner.js` → tests-map
`tests/core/sensitiveValueScanner.test.js`; `writeGuard.js` (new) → new
test file; mirror twin → path convention `tests/consistency/` if a scanner
parity test exists (executor verifies; else N/A noted in report).

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] No matched secret value appears in any return value, error, or test
      fixture (labels only — SPEC §12).
- [ ] Mirror twin updated or deviation recorded in Discussion.

## Dependencies

- (none)

## Interfaces

- Consumes: `sensitiveValueScanner.{scanText, isSensitiveDataGateEnabled,
  loadSensitiveAllowlist}`.

- Produces: `guardWritePayload(payload, {config})` and
  `redactWritePayload(payload, {config})` — consumed by TASK-004
  (mutateMemory reject-mode), TASK-005 (migrate redact-mode), TASK-007
  (export redact-mode), TASK-008 (module writers via mutateMemory).

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
Reject-mode for interactive/single writes, redact-mode for bulk lanes
(migration/export) per SPEC §14 — redact avoids silent record loss on bulk
ingest. Generic-credential is intentionally high-confidence-shaped
(`key=value` + ≥16 chars) to bound false positives; the allowlist is the
documented escape. Executor: check whether a scanner parity/consistency
test pins the twin's pattern list before editing the `.mjs` twin.

### 2026-09-25 · planner · devin/swe-2 (budget validator)
VERDICT was `needs_breakdown` (5 target files > 3) — DISMISSED: the count
includes 2 test files and the mandatory scanner-twin parity edit
(`sensitive-value-scanner.mjs` mirrors TOKEN_PATTERNS — verified
2026-09-25). Splitting scanner-extension from writeGuard would leave a
guard with no new patterns to test; the unit is one coherent deliverable
within the caller's ≤5-file bound.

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

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer (FixedTapir) / RED_OUTPUT: `FAIL tests/core/writeGuard.test.js (module not found)` + `scanText — TASK-002 new patterns > detects generic key=value credentials … expected false to be true` (2 failed | 23 passed before implementation)
- Status: done — all §Test Cases pass; `yarn vitest run tests/core/writeGuard.test.js tests/core/sensitiveValueScanner.test.js` → 38/38 pass; `git diff --check` clean.
- Changes: `src/core/sensitiveValueScanner.js` (+`private-key-block` whole-PEM pattern ordered before the BEGIN-marker pattern, +`generic-credential` key=value ≥16 pattern, +`redactText` export emitting `[REDACTED:<label>]` spans, allowlist + gate honored); `src/core/memory/writeGuard.js` (new: `guardWritePayload` reject-mode, `redactWritePayload` redact-mode, deep scan of text/meta string leaves/evidence locator+fingerprint, non-mutating, never throws, labels only); tests per §Test Files.
- Mirror twin: NOT updated — deviation recorded. The twin `.mjs` is the runtime hook's scanner; `tests/integration/sensitiveDataGuard.test.js` pins `password: "Sup3rS3cret-Value9"` / `api_key = "abcd1234efgh5678"` prompts as PASS (want 0). Adding `generic-credential` to the twin would flip shipped UserPromptSubmit hook behavior to block — out of scope for the memory write gate. Twin pattern list is intentionally a subset; `writeGuard` consumes only `src/core/sensitiveValueScanner.js`. Parity test (`tests/consistency/projectImportantRuntimeParity.test.js`) still passes — it compares scanText/gate/allowlist semantics on the shared corpus, none of which changed for the twin.
- Regression: parity + hooks suites pass except `keeps the dev mirror byte-identical to the template` — environmental: `.claude/` is gitignored install output absent in this worktree (pre-existing, unrelated to the diff).
- Leak safety: no matched value, prefix, or hash appears in any return value or fixture assertion; labels-only contract verified by cases 2 and 6.

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: devin/swe-2 (Model-Tier Guard Override per PLAN.md §Model-Tier Guard Override — single-model host)
- EXECUTOR_MODEL: devin/swe-2 (feature-implementer FixedTapir)
- VERIFICATION_RERUN: `yarn vitest run tests/core/writeGuard.test.js tests/core/sensitiveValueScanner.test.js` → 38/38 pass; `git diff --check` clean.
- FINDINGS:
  - Patterns match spec exactly; `private-key-block` correctly ordered before the BEGIN-marker pattern so `redactText` consumes the whole PEM span. `generic-credential` is high-confidence-shaped (key=value + ≥16 chars) as planned.
  - `writeGuard` contract honored: deep scan of text/meta string leaves/evidence locator+fingerprint; labels-only returns; non-mutating redact; gate-off and allowlist paths verified by tests.
  - Twin `.mjs` deviation ACCEPTABLE: verified `tests/integration/sensitiveDataGuard.test.js` pins `api_key = "abcd1234efgh5678"` as PASS (want 0) — adding `generic-credential` to the shipped UserPromptSubmit hook scanner would flip shipped blocking behavior, out of scope for the memory write gate. Parity test compares render semantics, not pattern lists. Task text explicitly permitted recording the deviation; it is documented in the Executor Report (minor: spec said "in Discussion", report placement is equivalent).
  - Minor: both guard functions fail-open on unexpected exception (`catch → ok:true`/passthrough). Consistent with the never-throws contract, but a security gate failing open is worth a future note if a fail-closed option is ever desired.
- NEXT_STATUS_FOR_INDEX: `approved`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C58 precedent). Reviewer independently re-ran Verification Commands.
