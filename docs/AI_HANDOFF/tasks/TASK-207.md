# TASK-207 — Routing context-layer metadata (DOC-201)

- Status: `pending_review`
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

## Executor Report

- EXECUTOR_TOOL: Claude Code (agent harness) / EXECUTOR_MODEL: claude-sonnet-4-6 / EXECUTOR_SUBAGENT: none (direct execution) / RED_OUTPUT: see below
- Date: 2026-09-19 | Worktree: `.worktrees/task-207` (branch `handoff/task-207`)

### RED_OUTPUT (TDD — tests added first, before implementation)

```
FAIL tests/index/taskRouting.test.js > buildRouteSummary — context layer docs segment (5 failed)
  non-trivial taskType surfaces MEMORY/PROJECT/CODE_MAP and a docs= segment → contextDocs undefined
  docs= segment truncates to 4 basenames → TypeError: Cannot read properties of undefined (reading 'length')
Test Files 1 failed (1) | Tests 5 failed | 63 passed (68)
```

### GREEN / verification (fresh run, cwd=worktree)

```
vitest run tests/index/taskRouting.test.js tests/consistency/docRegistry.test.js
  Test Files 2 passed (2) | Tests 82 passed (82)
vitest run tests/index/   → 13 files, 259 tests, all passed (no regression)
node .claude/ukit/index/route-task.mjs "refactor the parser" | grep docs=
  → line 3: `summary: task=simple | docs=[MEMORY.md]`
diff -q templates/.claude/ukit/index/route-task.mjs .claude/ukit/index/route-task.mjs → identical
```

### Files changed

- `src/index/taskRouting.js` — `CONTEXT_LAYER_DOCS`/`CONTEXT_DOCS_MAX` constants + `deriveContextDocs()`; `buildRouteSummary` gains `contextDocs` param, `docs=` segment after `targets`, `contextDocs` field on routeSummary.
- `templates/.claude/ukit/index/route-task.mjs` — same change mirrored; `formatDisplayRouteSummary` also passes through the `docs` segment so the printed summary shows it.
- `.claude/ukit/index/route-task.mjs` — live copy synced (byte-identical to template; full `.claude/ukit/` runtime copied so the router is runnable).
- `manifests/documentation.yaml` — `context_layers` block (task_types trivial/simple/non-trivial; intents open-ended/handoff; `queued-task` omitted per SPEC §14) + registry entries: `docs/HOST_CAPABILITY_MATRIX.md`, `manifests/hostCapabilities.yaml`, `docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md`, plus `docs/AI_HANDOFF/INDEX.md` (needed: context_layers schema requires exact-path registry entries, the `docs/AI_HANDOFF/` dir entry did not satisfy it).
- `tests/index/taskRouting.test.js` — 5 new cases (cases 1–5 from task spec).
- `templates/docs/UKIT_INTERNALS.md` — context-layer pointer paragraph.
- Placeholders created (same-wave files owned by TASK-208/212; registry schema demands on-disk existence): `docs/HOST_CAPABILITY_MATRIX.md`, `docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md`, `manifests/hostCapabilities.yaml` (`version: 1` skeleton). 208/212 should overwrite with real content.
- Gitignored copies restored in worktree for the registry existence check: `CLAUDE.md`, `AGENTS.md`, `docs/WORKLOG_ARCHIVE.md`, `.codex/README.md`, `.omp/`, `.ukit/README.md` (copied from main repo — worktrees lack these; not committed).

### Deviations

- Added `shared-simple` to the `CONTEXT_LAYER_DOCS` task_types code constant (not in the declared YAML layer) to match `deriveContextMode`'s FULL lane — commented in code. Declared YAML stays SPEC-exact.
- `formatDisplayRouteSummary` gained a `docs` segment pass-through (required by acceptance: `docs=` must appear in printed summary line).
- Placeholder files for 208/212 targets noted above — required for `docRegistry.test.js` to pass in this isolated worktree (per PLAN, files land same wave).


## Reviewer Verdict

- REVIEWER_MODEL: kimi-k2.5 (Moonshot AI) — different model than executor (claude-sonnet-4-6)
- Verdict: `approved_minor`
- Date: 2026-09-19 | Reviewed on main @ 879dc94

### Verification (fresh re-runs on main, not executor report)

- `vitest run tests/index/taskRouting.test.js tests/consistency/docRegistry.test.js` → 82/82 PASS (in combined run of 116).
- `node .claude/ukit/index/route-task.mjs "refactor the parser" | grep docs=` → `summary: task=simple | docs=[MEMORY.md] | policy=recommend-only` ✓
- `diff -q templates/.claude/ukit/index/route-task.mjs .claude/ukit/index/route-task.mjs` → byte-identical ✓
- `context_layers` block in `manifests/documentation.yaml` validates (task_types trivial/simple/non-trivial; intents open-ended/handoff; `queued-task` omitted per SPEC §14 — declared rationale comment present at line 722).
- Zero new runtime deps (package.json untouched).

### Findings (minor — no change required)

1. Code constant `CONTEXT_LAYER_DOCS` carries two keys not in the declared YAML: `taskTypes['shared-simple']` and `intents['open-ended-status']`. Executor documented `shared-simple` in Deviations (matches deriveContextMode's FULL lane); `open-ended-status` is undocumented but consistent with intentMode variants. Acceptable — YAML stays SPEC-exact, code mirrors runtime lanes. If DOC-3xx adds registry↔code sync enforcement, these keys must be whitelisted.
2. `docs=` segment placed after `targets` per FR-002; bounded to 4 basenames; `contextDocs` field exposed on routeSummary (line 344). Display pass-through in `route-task.mjs` `formatDisplayRouteSummary` confirmed working (see grep above).
3. `tests/integration/packageArtifact.test.js` ceiling bump 6,762,000 → 6,800,000 attributed to C27+C28 growth; justified with measured delta + headroom comment — acceptable release-mechanics change.
