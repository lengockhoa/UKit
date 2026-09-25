# TASK-002 — Privacy boundary audit + serialized-byte leak proof

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G1-FR04, §5
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Prove the pre-persistence privacy boundary end-to-end: run every
`leak-corpus.json` fixture through `sanitizeObserved` → `sanitizeForSupport`,
serialize the emitted bytes, and assert zero forbidden substrings survive —
reusing existing drop-and-count/salted-sha256 conventions, never building a
second redactor.

## Target Files

- `src/core/observability/privacy/allowlist.js` — audit vs `inventory/w0-threat-model.md` + G1-FR04; gap fixes only (additive allowlist entries, cap tuning only if a leak demands it)
- `src/core/observability/privacy/redaction.js` — gap fixes only
- `src/core/observability/privacy/sanitizeObserved.js` — gap fixes only
- `src/core/observability/privacy/sanitizeForSupport.js` — gap fixes only
- `tests/core/observability/privacy.test.js` — extend with corpus-scan proof
- `tests/fixtures/observability/leak-corpus.json` — add missing classes only if audit finds uncovered threat-model rows (path/PII-in-error, command-secret, unicode log-injection, symlink-destination marker)

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | allowlisted timing/count record survives both gates | `ok:true`, `redaction_version` stamped, no body/prompt/abs-path | synthetic clean record |
| 2 | edge | full `leak-corpus.json` → both gates → JSON.stringify bytes | 0 forbidden substrings in serialized output; every corpus case either rejected or clean | `tests/fixtures/observability/leak-corpus.json` |
| 3 | edge | rejection reason never echoes secret | `reason` is static code; asserting `JSON.stringify(reason)` contains no corpus secret substring | corpus cases producing `ok:false` |
| 4 | edge | giant unicode / log-injection / oversize payload | truncated or rejected; no forged JSONL line (`hasLineBreak` guard); ≤ `MAX_*` caps | crafted oversized/newline fixture |

## Test Files

- `tests/core/observability/privacy.test.js` — all cases (extend existing)

## Verification Commands

```bash
yarn vitest run tests/core/observability/privacy.test.js
yarn vitest run tests/core/sensitiveValueScanner.test.js
yarn vitest run tests/core/observability/support.test.js
```

Lint/typecheck: N/A (no project scripts).

## Acceptance Criteria

- [ ] Corpus byte-scan = 0 leaks on both private-gate and support-gate output.
- [ ] `REDACTION_VERSION` unchanged unless a redaction rule changed (bump requires reviewer sign-off note in Discussion).
- [ ] Rejection reasons static; no matched-content echo; fail-closed on unallowlisted keys.
- [ ] No diff outside Target Files.
- [ ] Reviewer verdict APPROVED / APPROVED-WITH-MINOR.

## Dependencies

- (none) — wave 1, parallel with TASK-001 (disjoint files)

## Interfaces

- Consumes: `scanText(text)` from `src/core/sensitiveValueScanner.js`; `w0-threat-model.md` residual-risk rows
- Produces: verified `sanitizeObserved(record, options?)` and `sanitizeForSupport(record, options?)` signatures unchanged — `{ ok:true, record } | { ok:false, reason }`; TASK-003 may reference `privacy_class` taxonomy cells.

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
The two-gate architecture (observed normalize-redact, support reject-only)
is correct-by-design already; this task's job is the *proof* plus closing
any allowlist/cap gap the corpus exposes. A corpus case that is rejected
outright counts as safe — assert both branches. If scan already passes,
record GREEN and audit-only; no manufactured churn.
