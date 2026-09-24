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

<!-- milestone entries per template format -->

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
