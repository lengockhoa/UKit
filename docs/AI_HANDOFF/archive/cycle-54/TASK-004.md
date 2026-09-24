# TASK-004 — Privacy gate: redaction before persistence

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (W0)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF-FR06; §10; §12
- Supersedes: `(none)`
- Supersedes by: `(none)`

## Goal

Implement the two-layer redaction boundary — `sanitizeObserved` (runtime canonical write gate) and `sanitizeForSupport` (independent stricter support gate) — with a leak corpus proving secrets/paths/PII never survive persistence.

## Target Files

- `src/core/observability/privacy/` (new dir) — `allowlist.js` (`ALLOWED_FIELDS`, `REDACTION_VERSION`, size caps), `sanitizeObserved.js` (`sanitizeObserved(record): { ok: true, record } | { ok: false, reason }`), `sanitizeForSupport.js` (`sanitizeForSupport(record)`, default-deny unknown payload fields) — ONE module target
- `tests/fixtures/observability/leak-corpus.json` (new) — forbidden-string fixtures (fake tokens, .env content, absolute paths, emails, multiline log-injection, unicode bombs)
- `tests/core/observability/privacy.test.js` (new)

## Progress

- 2026-09-24T16:58:06+0700 · milestone: red→green privacy gates · last-green: 118/118 privacy.test.js + 22/22 sensitiveValueScanner.test.js · files: src/core/observability/privacy/allowlist.js, src/core/observability/privacy/redaction.js, src/core/observability/privacy/sanitizeObserved.js, src/core/observability/privacy/sanitizeForSupport.js, tests/fixtures/observability/leak-corpus.json, tests/core/observability/privacy.test.js · drift: redaction.js added inside declared privacy/ dir as shared string-hygiene helper so the two gates stay independent at the decision layer

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | allowlisted metadata passes | record with only allowlisted fields (codes, timings, counts, IDs) → `ok: true`, output carries `privacy_class` + `redaction_version`, zero absolute paths/bodies | synthetic + corpus |
| 2 | edge | leak corpus neutralized | for every `leak-corpus.json` entry injected into error/command/feedback payloads: `sanitizeObserved` drops or redacts; scanning the returned record's serialized bytes finds ZERO forbidden strings; matched value never echoed in `reason` | leak-corpus.json |
| 3 | edge | support gate is stricter | a record passing `sanitizeObserved` but carrying a non-allowlisted payload field → `sanitizeForSupport` returns `{ ok: false, reason }` (fail-closed second boundary) | synthetic |
| 4 | edge | 5MB unicode + log injection payload | truncated or rejected per size cap; no forged JSONL-lookalike content survives; no exception escapes the module | leak-corpus.json |
| 5 | regression | sensitiveValueScanner signal reuse stays scoped | when `src/core/sensitiveValueScanner.js` signals a hit, redaction fires; scanner being absent/mocked-empty never silently passes a known-bad allowlist violation (default-deny holds) | mock scanner |

## Test Files

- `tests/core/observability/privacy.test.js` (new)

## Verification Commands

```bash
yarn vitest run tests/core/observability/privacy.test.js
yarn vitest run tests/core/sensitiveValueScanner.test.js
```

Lint/typecheck: N/A (no such script in package.json).

## Acceptance Criteria

- [ ] Both gates exist with SPEC §8 signatures; `REDACTION_VERSION` exported and stamped on outputs.
- [ ] Zero leak-corpus forbidden strings survive in any sanitized output (byte-scan test).
- [ ] Default-deny: unknown payload fields rejected by support gate even when scanner finds nothing.
- [ ] Existing scanner suite unaffected.
- [ ] Tests PASS after RED.

## Dependencies

- (none — consumes TASK-003's `validateSemanticRecord` only as an optional pre-check; file-disjoint from all W0 tasks)

## Interfaces

- Consumes: `src/core/sensitiveValueScanner.js` exports (existing, read-only); optionally `validateSemanticRecord` (TASK-003, file-disjoint)
- Produces: `sanitizeObserved(record)`, `sanitizeForSupport(record)` (TASK-006 recorder gate, TASK-009 support projector), `REDACTION_VERSION`, `ALLOWED_FIELDS` from `privacy/allowlist.js` (TASK-009 manifest).

---

## Discussion

### 2026-09-24 · planner · unic-smart (devin/swe-2)
→ @executor: user-entered free-text feedback is EXCLUDED by default (never persisted), per queued SPEC. Scanner reuse is one signal, never proof — the allowlist is the boundary. Do not modify `src/core/sensitiveValueScanner.js` itself (owned by C53 hardening).

---

<!-- Phase 3 executor append `## Executor Report` below this separator. -->

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:Exec004-2
SUMMARY: Implemented the two-layer redaction boundary under src/core/observability/privacy/: allowlist.js (ALLOWED_FIELDS, DENIED_PAYLOAD_FIELDS, ALLOWED_SUPPORT_PAYLOAD_FIELDS, REDACTION_VERSION, size/depth caps), redaction.js (shared string hygiene — vendor secrets, URIs-with-credentials, KEY= secret assignments, absolute POSIX/Windows paths, emails, control/format/zero-width chars, multiline=log-injection collapse), sanitizeObserved.js (canonical write gate: envelope allowlist, deny-list drop, recursive value redaction, caps, stamps privacy_class + redaction_version), sanitizeForSupport.js (independent fail-closed second gate: requires redaction_version stamp, rejects unknown envelope fields, default-denies non-allowlisted payload keys recursively, rejects residual forbidden content, tighter support caps). Leak corpus: 20 entries (fake tokens, .env content, absolute paths, emails, JSONL log-injection, unicode format bomb) byte-scanned against every sanitized output.
TEST_PLAN_FOLLOWED: task §Test Cases — all 5 cases implemented (allowlist pass, corpus neutralization ×5 injection fields, stricter support gate, 5MB+injection caps, scanner-signal scoping)
FILES_CHANGED:
  - src/core/observability/privacy/allowlist.js: new — REDACTION_VERSION, ALLOWED_FIELDS, DENIED_PAYLOAD_FIELDS, ALLOWED_SUPPORT_PAYLOAD_FIELDS, caps
  - src/core/observability/privacy/redaction.js: new — REDACTION_RULES, containsForbiddenContent, redactString (drift note: extra file inside declared privacy/ dir)
  - src/core/observability/privacy/sanitizeObserved.js: new — sanitizeObserved(record, options?)
  - src/core/observability/privacy/sanitizeForSupport.js: new — sanitizeForSupport(record, options?)
  - tests/fixtures/observability/leak-corpus.json: new — 20 forbidden-string entries
  - tests/core/observability/privacy.test.js: new — 118 tests
TESTS_ADDED:
  - tests/core/observability/privacy.test.js: allowlisted metadata passes; input not mutated; privacy_class stamped; 20 corpus entries × 5 injection fields byte-scan; reason never echoes secret; deny-list drop; support gate stricter (4 cases); 5MB truncation; multiline neutralization; circular payload; record cap rejection; scanner hit/empty/throwing (3 cases); ALLOWED_FIELDS export coverage
RED_OUTPUT: |
  FAIL tests/core/observability/privacy.test.js
  Error: Failed to load url ../../../src/core/observability/privacy/allowlist.js ... Does the file exist?
  Test Files 1 failed (1) — module did not exist (confirmed RED before implementation)
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/core/observability/privacy.test.js  (worktree has no node_modules; main repo vitest 2.1.9 used — same binary `yarn vitest` resolves)
  result: 118 pass / 0 fail / exit 0
  output_excerpt: |
    ✓ tests/core/observability/privacy.test.js (118 tests) 78ms
    Test Files  1 passed (1)
         Tests  118 passed (118)
  command: ../../node_modules/.bin/vitest run tests/core/sensitiveValueScanner.test.js
  result: 22 pass / 0 fail / exit 0
  output_excerpt: |
    ✓ tests/core/sensitiveValueScanner.test.js (22 tests) 4ms
    Test Files  1 passed (1)
         Tests  22 passed (22)
ISSUES: |
  - src/core/observability/privacy/redaction.js is a 4th file inside the declared privacy/ dir (shared detection primitives only; keep/drop/reject decisions stay in each gate). Flagged as drift in Progress.
  - sanitizeObserved keeps non-allowlisted payload fields after value sanitization (per test case 3's contract); the support gate is where default-deny rejects them.
  - Multiline strings collapse to [REDACTED:multiline] rather than newline-stripping — safest reading of "no forged JSONL-lookalike content survives".
HANDOFF_TO_REVIEWER: yes — handoff pipeline; orchestrator flips INDEX.md status
NEXT: ready for review
```

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: unic/unic-smart
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/core/observability/privacy.test.js && yarn vitest run tests/core/sensitiveValueScanner.test.js
  result: 118 pass / 0 fail; 22 pass / 0 fail (both fresh, exit 0)
TEST_PLAN_COVERAGE: all-followed — all 5 §Test-Cases implemented in tests/core/observability/privacy.test.js with real expect() assertions; RED_OUTPUT contains a genuine module-resolution failure (file absent pre-implementation); lint/typecheck N/A confirmed (no such script in package.json).
FINDINGS:
  critical: []
  important: []
  minor:
    - src/core/observability/privacy/allowlist.js:117 + sanitizeObserved.js:117-119 — MAX_RECORD_BYTES/MAX_SUPPORT_RECORD_BYTES are documented as *bytes* but enforced via JSON.stringify().length (UTF-16 code units); a record full of non-BMP chars can exceed the intended 64KiB byte budget ~2x before rejection. Fix doc or measure Buffer.byteLength(serialized,'utf8').
    - src/core/observability/privacy/redaction.js — 4th file inside the declared "ONE module target" privacy/ dir; harmless shared-hygiene helper, keep/drop decisions correctly stay in the gates, executor documented the drift in Progress/FILES_CHANGED. Acceptable; planner note for future target declarations.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Model isolation — executor self-reports devin/swe-2, reviewer runs unic/unic-smart on the single-model host; proceeding under PLAN.md "Model-Tier Guard Override" (OVERRIDE_APPROVED_BY: human, 2026-09-24): executor model unverified — human confirm. SensitiveValueScanner untouched (C53 ownership honored); scanner suite green. Redaction regexes are /g and lastIndex is reset before every test/replace — no stateful-regex carryover. Support gate fail-closed verified: version stamp required, envelope+payload default-deny, scanner-throw rejects.
