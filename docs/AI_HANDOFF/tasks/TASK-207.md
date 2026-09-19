# TASK-207 — Routing context-layer metadata (DOC-201)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-001, FR-002, §7 (context_layers schema)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Make the complexity→docs mapping machine-readable: declare `context_layers` in `manifests/documentation.yaml` and surface the selected doc layer as a `docs=` segment in the route summary line, in both the canonical `taskRouting.js` and its shipped/live mirrors.

## Target Files

- `manifests/documentation.yaml` — add top-level `context_layers` block (SPEC §7) + new entries: `docs/HOST_CAPABILITY_MATRIX.md`, `manifests/hostCapabilities.yaml`, `docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md` (batched here per PLAN §7 — those files are created same wave by TASK-208/212)
- `src/index/taskRouting.js` — `buildRouteSummary` gains `contextDocs` + `docs=` line segment (basenames, ≤4, after `targets`)
- `templates/.claude/ukit/index/route-task.mjs` — byte-sync the same change in the shipped mirror
- `.claude/ukit/index/route-task.mjs` — sync the gitignored live repo copy (same bytes as template)
- `tests/index/taskRouting.test.js` — new test cases
- `templates/docs/UKIT_INTERNALS.md` — short pointer: context layers are declared in `manifests/documentation.yaml` and surfaced via the route `docs=` segment

## Progress

<!-- append milestone entries per handoff.milestoneIntervalMin -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit/happy | `buildRouteSummary` with `taskType:'non-trivial'` | `routeSummary.contextDocs === ['docs/MEMORY.md','docs/PROJECT.md','docs/CODE_MAP.md']` and `line` contains `docs=[` | routingContext `{taskType:'non-trivial'}` |
| 2 | unit/happy | `taskType:'simple'` → `docs=[MEMORY.md]` segment | contextDocs has only `docs/MEMORY.md` | `{taskType:'simple'}` |
| 3 | edge (null/empty) | `taskType:'trivial'` or missing | no `docs=` segment; `contextDocs` empty | `{taskType:'trivial'}` / `{}` |
| 4 | edge (intent override) | `intentMode:'handoff'` appends `docs/AI_HANDOFF/INDEX.md` | INDEX.md present in contextDocs | `{taskType:'non-trivial', intentMode:'handoff'}` |
| 5 | edge (bounded) | layer lists >4 docs | segment truncated to 4 basenames | synthetic layer fixture |

## Test Files

- `tests/index/taskRouting.test.js` — cases 1-5
- `tests/consistency/docRegistry.test.js` — already extended by TASK-209 (wave 0) with `context_layers` schema validation; this task's YAML must pass it

## Verification Commands

```bash
./node_modules/.bin/vitest run tests/index/taskRouting.test.js tests/consistency/docRegistry.test.js
node .claude/ukit/index/route-task.mjs "refactor the parser" | grep -n "docs="
diff -q templates/.claude/ukit/index/route-task.mjs .claude/ukit/index/route-task.mjs
```

## Acceptance Criteria

- [ ] `docs=` segment appears in route summary line for simple/non-trivial; absent for trivial.
- [ ] `context_layers` block validates via `docRegistry.test.js` schema (paths exist as registry entries, ≤5 per layer).
- [ ] Canonical/mirror/live copies of route-task are identical for the changed region.
- [ ] All §Test Cases PASS; no regression in `tests/index/`.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-209 (wave 0) lands the `context_layers` schema validator tolerant to the block's absence — this task adds the block itself. Same-wave registry entries for TASK-208/212 files are batched here (PLAN §7); those tasks create the files in wave 1 too — wave-boundary `yarn test` validates coverage.

## Interfaces

- Consumes: `context_layers` schema from SPEC §7 (`task_types`, `intents` keys; intents v1 = `open-ended`, `handoff`).
- Produces: `routeSummary.contextDocs: string[]` (repo-relative paths); `routeSummary.line` segment `docs=[basename,...]` — TASK-210's doctor output must not parse it; consumers = display only.

---

## Discussion

(chưa có comment)

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->
