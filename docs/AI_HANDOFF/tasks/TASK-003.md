# TASK-003 — Baseline harness + report (tests, pack, latency, race, corruption)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003, §6 Integration/Performance, §8, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Build `scripts/bench/memory-baseline.mjs` — a Node ESM harness that runs the fixed
baseline checklist (memory-scoped vitest set, `npm pack --dry-run --json`, CLI
search/recall latency, route-task + reinject-context mirror probes, multi-process write
burst, corrupt-store probe) against temp copies of the TASK-002 fixtures, and emits
`baseline-report.json` + `baseline-report.md` per the SPEC §5 FR-003 schema.

## Target Files

- `scripts/bench/memory-baseline.mjs` (new) — the harness.
- `tests/bench/memoryBaseline.test.js` (new) — smoke + report-schema tests.

Generated artifacts (harness output, not edited targets): `docs/AI_HANDOFF/inventory/baseline-report.json` + `baseline-report.md`.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `--help` exits 0; smoke run writes schema-valid report | `node scripts/bench/memory-baseline.mjs --help` → exit 0; `--fixture-root tests/fixtures/memory-baseline --out <tmp>.json --runs 1 --skip pack,write-burst` → exit 0 and output JSON has keys meta/commands/latency/writeBurst/corruptStore/pack with meta.sha/version/node/os/arch/date present | corpus from TASK-002 |
| 2 | edge (concurrency) | `write-burst verdict recorded` | Report `writeBurst` = `{processes:4, writesPerProcess:10, expectedWrites:40, persistedWrites:<int>, lostUpdates:<int>, verdict ∈ {reproduced, not-reproduced, error}}` — measured, never asserted | temp copy of fixture store |
| 3 | edge (fault) | `corrupt-store probe leaves bytes unchanged` | After a read probe against a temp copy of the `corrupt-json` fixture, `corruptStore.fileBytesUnchanged === true` (sha256 before === after) and `wroteEmpty` is recorded | corrupt-json fixture |
| 4 | edge (privacy) | `report contains no prompt/body text` | Serialized report JSON contains no fixture payload strings and no record `content`/`summary` field values — only ids/counts/latency/exit codes | generated report |

## Test Files

- `tests/bench/memoryBaseline.test.js` — all four cases above (smoke run uses `--runs 1 --skip pack,write-burst` to stay fast; full run is a Verification Command).

## Verification Commands

```bash
yarn test tests/bench/memoryBaseline.test.js
node scripts/bench/memory-baseline.mjs --fixture-root tests/fixtures/memory-baseline --out docs/AI_HANDOFF/inventory/baseline-report.json
# Lint/typecheck: N/A — package.json defines no lint/typecheck script.
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Full harness run exits 0 and writes both `baseline-report.json` and `baseline-report.md`.
- [ ] Report `commands[]` covers the SPEC §5 FR-003 checklist (memory-scoped vitest set, `npm pack --dry-run --json`, CLI search+recall probes, route-task probe, reinject-context probe, write burst, corrupt store).
- [ ] `meta.fs` recorded as `local`; SMB noted absent (SPEC §14).
- [ ] Harness never touches the repo's own `.ukit/` store — all probes run against temp copies / fixture dirs.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (inventory — checklist cross-references the inventoried entry points)
- TASK-002 (fixture corpus — `--fixture-root` input and corrupt-json fixture)

## Interfaces

- Consumes: `tests/fixtures/memory-baseline/manifest.json` (TASK-002) — entries
  `{id, category, path, labels, sha256}`; inventory table paths (TASK-001) for the
  probe checklist. Entry points invoked: `node bin/ukit memory search|recall|add`,
  `node template_project/.claude/ukit/index/route-task.mjs "<probe>" --root <dir>`,
  `node template_project/.claude/ukit/runtime/reinject-context.mjs` (env
  `CLAUDE_PROJECT_DIR=<dir>`, stdin `{"session_id":"bench"}`).
- Produces: `docs/AI_HANDOFF/inventory/baseline-report.json` — schema per SPEC §5
  FR-003; metric ids consumed by TASK-004 `evidence` pointers and by W1+ gates.

---

## Discussion

### 2026-09-24 · planner · @slow (devin/swe-2)
Verdicts are data, not assertions: `reproduced` for the write burst is a valid GREEN
outcome (it proves the race exists — that IS the baseline finding). Harness exit codes:
0 = ran to completion, 1 = usage/fixture error, 2 = harness crash. Per-probe timeout
30s default → verdict `error`. Keep probe text out of the report: reference fixture
ids only (SPEC §7 privacy rule).

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->
