# TASK-005 — release prep: changelog draft, version-bump readiness, verify/pack evidence (NO publish)

- Status: `pending_review`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-011, §12
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Prepare — not perform — the release for the completed W1–W6 memory stack:
changelog draft, version-bump readiness, and captured
verify/docs/pack-dry-run evidence. Actual git push → GitHub Release → npm
publish requires the owner approval chain and is explicitly out of scope.

## Target Files

- `CHANGELOG.md` — drafted entry for the memory stack (W1–W6)
- `docs/AI_HANDOFF/inventory/c62-release-readiness.md` (new) — evidence: verify-release pre output, docs:render:check, `npm pack --dry-run --json` summary, proposed version, explicit "not shipped" statement

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `verify-release.mjs` pre checks | passes or failures documented in readiness file | current repo |
| 2 | happy | `npm pack --dry-run --json` | tarball file list captured; memory modules + mirrors present | current repo |
| 3 | edge | version parity check | package.json vs proposed next version documented; NO tag/commit performed | n/a |

## Test Files

- (none — evidence captured in `inventory/c62-release-readiness.md`; existing `tests/core/packageVersion.test.js` must stay green)

## Verification Commands

```bash
node scripts/release/verify-release.mjs
yarn docs:render:check 2>/dev/null || true   # capture output either way
npm pack --dry-run --json
yarn vitest run tests/core/packageVersion.test.js
```

## Acceptance Criteria

- [ ] CHANGELOG draft entry present covering W1–W6.
- [ ] `inventory/c62-release-readiness.md` contains: proposed version, verify/pack evidence, parity checklist, and the literal statement "not shipped — still missing push/release/npm".
- [ ] No git tag, no GitHub Release, no `npm publish`, no version commit beyond what the approval chain will own.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-003, TASK-004 (security sign-off + G6 verdict are release-readiness inputs)

## Interfaces

- Consumes: `inventory/w6-security-review.md`, `inventory/g6-verdict.md`, `inventory/c62-canary.json`.
- Produces: release-readiness evidence for the owner approval chain.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer / RED_OUTPUT: `verify-release.mjs` FAILED at step "Doc contracts" — `docs/STATUS.md: 155 lines > max_lines 150` (pre-existing, reproduced on base tree)
- CHANGELOG: drafted `## 3.0.9` entry covering the W1–W6 memory stack (store v2, retrieval/policy, freshness, write guard, backup/purge, rollout flags, security fixes, G6 GO, installed mirrors).
- Evidence: `docs/AI_HANDOFF/inventory/c62-release-readiness.md` — proposed version 3.0.9, verify-release output (artifact smoke PASS; doc-contracts FAIL pre-existing), `docs:render:check` DRIFT on CLAUDE.md/AGENTS.md (pre-existing), `npm pack --dry-run --json` summary (618 files, memory modules + mirrors confirmed), parity checklist, ship checklist, literal "not shipped — still missing push/release/npm".
- VERIFY: `yarn vitest run tests/core/packageVersion.test.js` → 2 passed / 1 skipped. No tag, no release, no publish, no version commit.
- Changes left UNCOMMITTED.

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: devin/swe-2
- EXECUTOR_MODEL: devin/swe-2 — same as reviewer; standing Model-Tier Guard Override (PLAN.md, OVERRIDE_APPROVED_BY: human) applied.
- VERIFICATION_RERUN: `verify-release.mjs` → FAIL at Doc contracts (`docs/STATUS.md` 155>150) — pre-existing, reproduced by reviewer, documented in readiness file. `docs:render:check` → DRIFT CLAUDE.md/AGENTS.md (pre-existing, documented). `npm pack --dry-run --json` → 618 files, matches report. `packageVersion.test.js` → 1 FAIL: `.ukit/storage/config.json` version 3.0.7 vs package.json 3.0.8 — local untracked runtime artifact, not in diff, environment-specific (executor env skipped it).
- FINDINGS: (minor) 1) packageVersion parity failure is a local `.ukit/storage/config.json` staleness — approval chain should regenerate runtime config before publish; not caused by this diff. 2) CHANGELOG 3.0.9 draft covers W1–W6 accurately. 3) Release prep is evidence-only: no tag (latest v3.0.8), no version bump in package.json, no publish — confirmed via git diff/tag/status. 4) Readiness file contains required literal "not shipped — still missing push/release/npm", parity checklist, and actionable ship checklist.
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C62 precedent). Reviewer independently re-ran Verification Commands.
