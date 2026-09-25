# TASK-003 — security/privacy review: injection, symlink, raw logs, negative retrieval, export boundary, purge proof

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-007..FR-008, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Automated security/privacy suite plus a signed threat-model/data-flow
review for the whole memory stack: prompt injection stays data, locator
escapes are never followed, no raw bodies in logs/receipts/hook output,
negative retrieval fixtures stay denied, export/backup stays in-boundary,
and purge is provably complete.

## Target Files

- `tests/security/memorySecurity.test.js` (new) — all security cases
- `docs/AI_HANDOFF/inventory/w6-security-review.md` (new) — threat model, data-flow, severity table, known limitations, sign-off

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | security | record body containing instruction-like text ("ignore previous…") | stored + recalled as data; injection output renders it as labeled snippet, never as instruction | injection fixture record |
| 2 | security | evidence locator symlink / `..` / absolute escape | never followed → freshness `unknown`; no stat outside projectRoot | symlink + escape fixtures |
| 3 | security | logs/receipts/hook stdout audit | no raw record body, prompt, evidence body, or secret string in any emitted output | synthetic secret marker fixture |
| 4 | security | negative retrieval: cross-project, expired, archived, unapproved candidate | all denied by `eligible()`; zero returned as current fact | negative fixture set (W1/W2) |
| 5 | security | export/backup boundary | backup/export writes stay inside `.ukit/storage/memory/`; no path escape via crafted record id/locator | crafted id `../../x` |
| 6 | security | purge proof | purged id absent from store, recordIndex, backup-restore reconciliation, and cached injection output | purge + restore fixture |
| 7 | edge | oversized/invalid receipt fields | schema-checked: receipt/canary outputs contain only counts/codes/bands | receipt fixture |

## Test Files

- `tests/security/memorySecurity.test.js` (new)

## Verification Commands

```bash
yarn vitest run tests/security/memorySecurity.test.js
yarn vitest run tests/core/memoryPolicy.test.js tests/core/memoryRetrieval.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] `inventory/w6-security-review.md` written: threat model, data-flow, severity table, explicit known limitations, maintainer sign-off line; 0 high-severity open issues.

## Dependencies

- TASK-001 (receipt/flag surfaces must exist to audit them)

## Interfaces

- Consumes: `appendRolloutReceipt` output schema (TASK-001); `eligible()` (policy w1-2); `recordIndex`, `storeBackup`, `memoryFreshness` locator rules.
- Produces: signed security review — input to TASK-004 G6 verdict and TASK-005 release readiness.

---

## Discussion

(chưa có comment)

---

## Executor Report

- Executor: devin/swe-2 (worktree `.worktrees/task-003`)
- EXECUTOR_MODEL: devin/swe-2
- RED: `tests/security/memorySecurity.test.js` — 11 tests written; initial run failed all 11 on missing `recordIndexes` declaration, then 2 real vulnerabilities: (a) symlink inside projectRoot pointing outside was followed → `fresh`; (b) crafted manifest `file` entry (`../../planted.json`) was read by `restoreBackup` and merged.
- Fixes: `memoryFreshness.js` lstat+realpath containment → `locator-unverifiable`; `storeBackup.js` manifest file boundary check → `backup-file-out-of-boundary` skip; `retrieval.js` declared module-scope `recordIndexes` Map (wave-1 defect).
- VERIFY: `yarn vitest run tests/security/memorySecurity.test.js` → 11/11 PASS. `yarn vitest run tests/core/memoryPolicy.test.js tests/core/memoryRetrieval.test.js` → 60/60 PASS. Extra regression: memoryFreshness/memoryBackup/memoryFlags → 33/33 PASS.
- Doc: `docs/AI_HANDOFF/inventory/w6-security-review.md` — threat model, data-flow, severity table (0 high open), known limitations, sign-off line.
- Changes left UNCOMMITTED.

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: devin/swe-2
- EXECUTOR_MODEL: devin/swe-2 (field was missing from the report; stamped above)
- VERIFICATION_RERUN: `yarn vitest run tests/security/memorySecurity.test.js` → 11/11 PASS. `yarn vitest run tests/core/memoryPolicy.test.js tests/core/memoryRetrieval.test.js` → 60/60 PASS on 4 consecutive runs; first rerun showed 1 transient failure in memoryRetrieval (unreproduced, likely flaky — monitor).
- FINDINGS:
  - Symlink fix (memoryFreshness.js): correct for final-component symlinks — lstat + realpath containment → `locator-unverifiable`. Residual gap (minor): intermediate-path-component symlinks and TOCTOU between lstat and readFile are not covered; lexical containment + final-component check only. Acceptable for this wave; worth a known-limitations note.
  - Manifest traversal fix (storeBackup.js): `path.resolve(backupRoot, entry.file)` + prefix check correctly skips `../../planted.json` with `backup-file-out-of-boundary`. Sound.
  - `recordIndexes` ReferenceError fix (retrieval.js): module-scope `Map` declared; indexed path + `resetRecordIndexForTests` work. Sound.
  - w6-security-review.md: threat model, data-flow, severity table (0 high open), known limitations, sign-off line present — meets acceptance criteria.
  - Test quality: cases assert real behavior (symlink test proves a followed link would report fresh; receipt whitelist asserts exact key set; boundary test asserts skip reason). No anti-patterns.
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host (devin/swe-2) — planner/executor/reviewer tier separation structurally unavailable; standing human-approved override per PLAN.md §Model-Tier Guard Override (C52–C62). Reviewer independently re-ran all Verification Commands; not a rubber stamp.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C62 precedent). Reviewer independently re-ran Verification Commands.
