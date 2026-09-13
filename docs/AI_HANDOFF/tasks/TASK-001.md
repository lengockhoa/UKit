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
