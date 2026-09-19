# TASK-215 — Dead-doc detection check (DOC-303)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-005, §FR-006
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Add a `dead-docs` check (severity `warning`) to `src/core/docContracts.js`: `.md` files under docs scope that are not registry entries, not `source_of_truth` targets, and have zero inbound markdown links get flagged as orphans. Export the link-index helpers so TASK-216 reuses them.

## Target Files

- `src/core/docContracts.js` — new `dead-docs` check wired into `runDocContractChecks` (after `budgets`, before `templates`); exported helpers `collectScannableDocs(rootDir, registry)` and `computeInboundLinkIndex(rootDir, mdFiles)`; exclusion list per SPEC §FR-006.
- `tests/consistency/docContracts.test.js` — new describe block for `dead-docs` on tmpdir fixtures.

## Progress

(planner: executor appends milestone entries per RULES.md)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | registered + inbound-linked docs pass; unregistered unlinked doc flagged | `dead-docs` warning names `docs/ORPHAN.md`; linked doc absent from detail | tmpdir: registry entry `docs/A.md` linking `docs/B.md`; orphan `docs/ORPHAN.md` |
| 2 | edge | empty scope — no `.md` files at all beyond registry | check `passed: true` (not skipped, not error) | tmpdir with registry + one registered file only |
| 3 | edge | doc referenced only as `source_of_truth` of another entry, or inside a dir-type `entry.path` (`docs/x/`) | not flagged | fixture: dir entry covering the file; `source_of_truth` pointing at unlinked file |
| 4 | edge | exclusions honored: `CHANGELOG.md`, `README.md`, `docs/AI_HANDOFF/archive/cycle-1/X.md` unlinked | never flagged | fixture planting excluded unlinked files |
| 5 | unit | >10 dead docs → detail truncates with `(+N more)` | detail lists 10 + count suffix | fixture with 12 orphans |

## Test Files

- `tests/consistency/docContracts.test.js` — extends existing file (reuse `makeTmpDir`/`writeRegistry` helpers).

## Verification Commands

```bash
yarn test tests/consistency/docContracts.test.js
node bin/ukit doctor --docs   # smoke: dead-docs line appears, warning severity
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Check never throws; warning severity only — `summary.errors` unchanged by dead-docs findings.
- [ ] `collectScannableDocs` + `computeInboundLinkIndex` exported for TASK-216.
- [ ] Không regression ở suite liên quan (`yarn test tests/consistency/`).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — but must land before TASK-216 (same files, sequential wave 1).

## Interfaces

- Consumes: existing internals of `docContracts.js` (`walkFiles`, `readText`, `canonicalMdFiles`, `makeCheck`, `MD_LINK_RE`).
- Produces (consumed by TASK-216): `collectScannableDocs(rootDir, registry) → Promise<string[]>` (repo-relative `.md` paths in dead-doc scope); `computeInboundLinkIndex(rootDir, mdFiles) → Promise<Map<relPath, Set<referrerRelPath>>>`; check id `dead-docs` in report.

---

## Discussion

(chưa có comment)

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
