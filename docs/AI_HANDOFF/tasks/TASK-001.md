# TASK-001 — Freshness resolver (M05-02)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003, FR-004; §7; §8; §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Create `src/core/memory/memoryFreshness.js` — a bounded resolver that maps a
v2 record's evidence to `{state: 'fresh'|'stale'|'unknown', detail}` using
file fingerprints and caller-supplied watermarks. Unknown is a label, never
an upgrade; I/O is capped at ≤8 evidence-locator stats per record with no
directory walks and no git spawns inside the module.

## Target Files

- `src/core/memory/memoryFreshness.js` (new) —
  `resolveRecordFreshness(record, { projectRoot, watermarks = {}, now } = {})
  → Promise<{state, detail}>` and
  `fileFingerprint(absPath) → Promise<'fs:<mtimeMs>:<size>'|null>`.
  File evidence (`kind:'file'`): locator resolved against `projectRoot`;
  absolute or `..`-escaping locators → `unknown` (`locator-unverifiable`),
  never stat'ed. Missing file → `stale`/`file-missing`; stored fingerprint
  `fs:` mismatch or `sha1:` content-hash mismatch → `stale`/`file-changed`;
  match → `fresh`; no fingerprint → `unknown`/`file-unverified`. Non-file
  evidence (`command|ledger|manual|import`): compare `watermarks[kind]`
  against `entry.observed_at`/record `revision` when supplied; absent →
  `unknown`/`watermark-missing`; moved → `stale`/`watermark-stale`. No
  evidence → `unknown`/`no-evidence`. Aggregate: any stale → stale; else
  any unknown → unknown; else fresh. Every fs error → that entry `unknown`.
- `tests/core/memoryFreshness.test.js` (new) — cases 1–10.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | file evidence + matching `fs:` fingerprint | `{state:'fresh'}` | tmpdir file + record with `fs:<mtime>:<size>` |
| 2 | edge (missing) | file evidence, file deleted | `stale`/`file-missing` | record pointing at absent path |
| 3 | edge (changed) | file evidence, content appended (size/mtime differ) | `stale`/`file-changed` | fingerprint taken, then file modified |
| 4 | edge (unverified) | file evidence without fingerprint | `unknown`/`file-unverified` | existing file, fingerprint null |
| 5 | edge (escape) | locator `../../etc/x` or absolute outside root | `unknown`/`locator-unverifiable`; no stat outside root (spy on fs) | record with escaping locator |
| 6 | edge (no-evidence) | record with `evidence: []` | `unknown`/`no-evidence` | minimal record |
| 7 | edge (watermark) | `kind:'command'` evidence + `watermarks.command` moved | `stale`/`watermark-stale`; absent watermark → `unknown`/`watermark-missing` | record + watermarks arg |
| 8 | edge (aggregate) | evidence mix fresh+unknown / fresh+stale | unknown wins over fresh; stale wins over all | multi-entry record |
| 9 | edge (sha1) | `sha1:<hex>` fingerprint, content changed | `stale`/`file-changed`; unchanged → `fresh` | tmpdir file + sha1 fingerprint |
| 10 | edge (bounded/never-throw) | 8 evidence entries, one EACCES | ≤8 stat calls (spy), error entry → `unknown`, resolver resolves not rejects | chmod-0 file or mocked stat |

## Test Files

- `tests/core/memoryFreshness.test.js` (new) — cases 1–10.

## Verification Commands

```bash
yarn vitest run tests/core/memoryFreshness.test.js
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: new module → tests-map.json has no entry; new dedicated
test file satisfies the ≥1 file floor (path convention for
`src/core/memory/*` → `tests/core/`).

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] `resolveRecordFreshness` never rejects; per-entry errors → `unknown`.
- [ ] ≤8 fs stats per record, evidence locators only; no dir walk, no git
      spawn, no unbounded scan (SPEC FR-004).
- [ ] Escaping/absolute locators never followed (SPEC §10).
- [ ] Aggregate precedence stale > unknown > fresh; unknown never upgrades.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — wave 1.

## Interfaces

- Consumes: record shape from `records.js` (`evidence[]` `{kind, locator,
  observed_at, fingerprint?, trust_tier}`, `revision`, `created_at`);
  `MAX_EVIDENCE` bound.
- Produces: `resolveRecordFreshness(record, {projectRoot, watermarks?, now?})
  → Promise<{state:'fresh'|'stale'|'unknown', detail:string}>` and
  `fileFingerprint(absPath) → Promise<string|null>` — consumed by TASK-003
  (`retrieval.js`) and mirrored by TASK-004
  (`runtime/memory-freshness.mjs`, fs-fingerprints only, watermarks omitted).

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
Resolver is deliberately free of git spawns — watermarks arrive from the
caller (TASK-003 supplies `{command: getHeadSha(projectRoot)}` behind
try/catch). `fs:` fingerprint = mtime+size (cheap); `sha1:` honored for
writers needing content proof — bounded single-file hash only when that
evidence entry is checked. Mirror (TASK-004) implements fs-fingerprint
verdicts only; non-file evidence → `unknown` there by construction.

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

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer (EasternClam) / RED_OUTPUT: `Test Files 1 failed (1) — no tests` (module `memoryFreshness.js` did not exist; import resolution failure)
- Status: `pending_review`
- Date: 2026-09-25

### What was done

- Created `src/core/memory/memoryFreshness.js` exporting
  `resolveRecordFreshness(record, {projectRoot, watermarks = {}, now})` and
  `fileFingerprint(absPath) → 'fs:<mtimeMs>:<size>'|null`.
- File evidence: locator resolved against `projectRoot`; absolute or
  `..`-escaping locators → `unknown`/`locator-unverifiable`, never stat'ed.
  Missing → `stale`/`file-missing`; `fs:` or `sha1:` mismatch →
  `stale`/`file-changed`; match → `fresh`; no/unknown fingerprint →
  `unknown`/`file-unverified`. `sha1:` triggers a bounded single-file hash.
- Non-file evidence: `watermarks[kind]` — string watermarks compare against
  `entry.locator` (e.g. command→head sha), numeric against
  `entry.observed_at` (fallback `record.revision`); absent →
  `unknown`/`watermark-missing`; moved → `stale`/`watermark-stale`.
- Aggregate precedence stale > unknown > fresh; `evidence: []` →
  `unknown`/`no-evidence`. Never rejects; per-entry fs errors → `unknown`.
  I/O bounded at `MAX_EVIDENCE` (8) stats, evidence locators only; no dir
  walks, no git spawns.
- Created `tests/core/memoryFreshness.test.js` — cases 1–10 (11 tests incl.
  `fileFingerprint` unit).

### Verification

- `yarn vitest run tests/core/memoryFreshness.test.js` → 11/11 PASS
  (run via `../../node_modules/.bin/vitest`; worktree node_modules symlinked).
- `git diff --check` → clean. Changes left UNCOMMITTED.
