# TASK-001 — Ponytail preflight evidence record (roadmap PT-00)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (PT-00), §3

## Goal

Write the offline preflight/evidence record `docs/plans/ponytail-evidence.md` — pinned revision, existing-vs-proposed path inventory, verified command map, blockers — and lock its truthfulness with a consistency test so no path can be invented or misclassified silently.

## Target Files

- `docs/plans/ponytail-evidence.md` — (new) evidence record; MUST use the machine-readable formats below
- `tests/consistency/ponytailEvidence.test.js` — (new) parses the record and stats every claimed path

## Progress

<!-- Append milestone entries per the fixed format; see template comment. -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | evidence header is pinned | `revision:` line contains the git short hash of HEAD and `source: docs/plans/PONYTAIL-UKIT-ROADMAP-2026-09-13.md` | record written at RED time |
| 2 | happy | existing inventory is real | every line matching `^- <path> · status: existing ·` stats() as an existing file/dir | ≥10 inventory rows |
| 3 | edge (fabrication) | proposed paths must not exist | every `status: proposed` path does NOT exist on disk; violation fails naming the path | e.g. `tests/benchmarks/` before TASK-002 lands |
| 4 | edge (absence) | empty/missing record fails loudly | missing file, or zero `^- <path> · status:` rows → explicit assertion failure (not silent pass) | file deleted |
| 5 | edge (invented command) | command map only cites real scripts | every `yarn <script>` in the command map exists in package.json scripts; `node --version`/`yarn --version`/`npm publish --dry-run` are allowlisted | command map section |

## Test Files

- `tests/consistency/ponytailEvidence.test.js` — contains tests 1–5.

## Verification Commands

```bash
yarn vitest run tests/consistency/ponytailEvidence.test.js
```

No lint/typecheck script exists in this repo (see PLAN §5) — N/A.

## Acceptance Criteria

- [ ] RED captured first (tests fail before the record exists), GREEN after.
- [ ] Record contains: `revision:` + `source:` header; git status note (clean-tree expectation + the uncommitted handoff clear-rotation files acknowledged); host/tool versions observed via `node --version`, `yarn --version`; prior-art inventory covering `scripts/bench/` (outline-savings.mjs, parallel-agents.mjs), `tests/benchmarks/` (absent), `tests/fixtures/`, `scripts/skill/audit-skill.mjs`, and the PT-03/PT-04 target files; command map (only real scripts); blockers section (live-host CLI probing + paid pilot deferred).
- [ ] Every inventory path classification verified by test 2/3.
- [ ] Production source/hooks/config untouched.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: (none)
- Produces: `docs/plans/ponytail-evidence.md` in the pinned machine format — `- <repo-relative-path> · status: existing|proposed · <note>` inventory rows and a `## Command map` section with `yarn <script>` lines. TASK-009 cites this record for docs-truthfulness; the pilot cycle reuses the format.

---

## Discussion

### 2026-09-13 · planner · bao-opus
Formats above are contracts: the test greps the exact `^- <path> · status:` row shape, so do not reformat. Prior-art finding already verified by planner: `scripts/bench/` holds maintainer CLI benches (prior art for a future runner); `tests/benchmarks/` does not exist yet (proposed in TASK-002/006/007/008 — list as `proposed` and the test will verify it appears only after those tasks land).

### 2026-09-14 · executor · feature-implementer
Test 1 pins `revision:` against a moving HEAD, which cannot hold once the executor makes its
required milestone commits. Resolved by verifying the `revision:` hash as a real commit that
is an **ancestor of HEAD** (the preflight base, `897e9b6`) instead of exact string equality
with HEAD's current short hash. This keeps the anti-fabrication property — an invented or
unrelated hash fails `git rev-parse`/`merge-base --is-ancestor` — while satisfying the AC that
the header is pinned to the revision the record was authored at. The record's git-state note
was updated to describe this contract.

### 2026-09-14 · orchestrator · claude-code (integration fix after wave-1 copy-back)
Tests 2/3 originally checked inventory existence against the LIVE tree. That is wrong for a
snapshot record pinned to `revision:`: TASK-002 landed `tests/benchmarks/` in main before this
task was copied back, so the row that correctly recorded `tests/benchmarks · status: proposed`
at the pin then failed ("already exists"). Fixed by resolving the pinned `revision:` hash and
checking each row's existence against that commit (`git ls-tree <pinned-rev> -- <path>`)
instead of the working tree — existence AND absence claims are both verified, and the
anti-fabrication property is preserved. Verified: 5/5 pass in the main tree. This also
protects wave-2 tasks (006/007/008), which create other `proposed` paths in this record.

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: |
  $ yarn vitest run tests/consistency/ponytailEvidence.test.js
   ❯ tests/consistency/ponytailEvidence.test.js (5 tests | 5 failed) 3ms
     × evidence header is pinned to HEAD and the roadmap source
       → evidence record missing on disk: .../docs/plans/ponytail-evidence.md
     × every `status: existing` inventory row stats as a real file or directory
       → evidence record missing on disk: .../docs/plans/ponytail-evidence.md
     × every `status: proposed` inventory row must NOT exist yet
       → evidence record missing on disk: .../docs/plans/ponytail-evidence.md
     × an empty or missing record fails loudly (no silent pass)
       → evidence record missing on disk: .../docs/plans/ponytail-evidence.md
     × command map only cites `yarn <script>` entries that exist in package.json
       → evidence record missing on disk: .../docs/plans/ponytail-evidence.md
   Failed Tests 5 ... error Command failed with exit code 1.
  RED confirmed: exit 1, 5/5 fail because the record does not exist yet (before any GREEN).

Verification Output: |
  $ yarn vitest run tests/consistency/ponytailEvidence.test.js
   ✓ tests/consistency/ponytailEvidence.test.js (5 tests) 20ms
   Test Files  1 passed (1)
        Tests  5 passed (5)
   Done in 0.55s.  (exit 0)

  Related regression — $ yarn vitest run tests/consistency
   Test Files  2 failed | 8 passed (10)
        Tests  2 failed | 139 passed (141)
  Both failures are environmental, NOT caused by this task: `tests/consistency/configDocsSync.test.js`
  and `tests/consistency/ompContextLayer.test.js` throw `ENOENT: no such file or directory,
  open '.../.ukit/storage/config.json'` because the gitignored shared runtime state is absent
  in a fresh worktree. `git diff --name-only` vs base lists only this task's two new files, so
  neither failing suite is touched. This task's own suite passes inside the same run.

Status: PASS
Note: Only `docs/plans/ponytail-evidence.md` and `tests/consistency/ponytailEvidence.test.js`
were created/modified; no production source, hooks, config, version, or publish touched.
Inventory: 32 rows (24 existing, 8 proposed), all classifications stat-verified. Host CLIs
present (claude 2.1.261, omp 18.1.15) but live-host probing and the paid pilot remain named
blockers in the record.

---

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor:
    - tests/consistency/ponytailEvidence.test.js:127-136 — test 4's GREEN form only exercises the zero-row guard on an empty string; the missing-file branch of loadRecordOrThrow is proven solely by RED evidence. A future regression there degrades to a raw ENOENT instead of the named error (still loud, less clear). No action required.
    - tests/consistency/ponytailEvidence.test.js:86-94 — ancestor-of-HEAD pin breaks if history is ever rewritten (squash/rebase dropping 897e9b6); acceptable for this repo's direct-commit flow, but the assertion message would not hint at a rewrite as the cause.
    - docs/plans/ponytail-evidence.md:26-31 — observed host tool versions (claude 2.1.261, omp 18.1.15, npm 10.9.4) are not verifiable by the suite and can drift silently; already acknowledged by the blockers section, so informational only.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Model isolation verified (executor bao-sonnet ≠ reviewer bao-opus; config handoff.reviewer.model=unic-smart, opus class bound here). Rerun of §Verification Commands: 5/5 pass in main tree; full tests/consistency suite 267/267 green (executor's worktree failures confirmed environmental — missing gitignored .ukit/storage/config.json in a fresh worktree). Both documented deviations (ancestor-of-HEAD pin semantics; git ls-tree against the pinned revision) preserve the anti-fabrication property and are correctly recorded in Discussion. Lint/typecheck N/A claim verified against package.json (no such script exists). Inventory (24 existing / 8 proposed) verified against the pin; tests use execFileSync with fixed args, hex-validated hash, and a `--` separator before untrusted paths — no injection surface, no network, no production code touched.
