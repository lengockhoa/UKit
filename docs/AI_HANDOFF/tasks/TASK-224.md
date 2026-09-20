# TASK-224 — Router v2-memory lane: listMemoryItems reads records.json (SI-101)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §7 (wave 0)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §3 (FR-001), §8 (schemas), §11 (mirror drift risk)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Close the audit gap "route/memory lane is v1-only": `listMemoryItems`
(~`.claude/ukit/index/route-task.mjs:3962`) reads only the legacy
`projects/`/`sessions/` dirs (empty in real installs). Extend it to also read
`.ukit/storage/memory/v2/records.json` so approved v2 records
(`project_rule`, `procedure`, etc.) can surface as `previous-context`
snippets and influence routing. Mirror change byte-identical into
`templates/.claude/ukit/index/route-task.mjs`.

## Target Files

- `.claude/ukit/index/route-task.mjs` — v2 lane in `listMemoryItems`, `record` branch in `buildPreviousContextSnippet`, fingerprint key bump `'route-memory-v1'`→`'route-memory-v2'` (~line 4063)
- `templates/.claude/ukit/index/route-task.mjs` — byte-identical copy of the edited working file
- `tests/handoff/cycle31/route-memory-v2.test.mjs` — NEW

## Implementation notes

- Read `path.join(runtimeRoot, 'v2', 'records.json')` via the file's existing
  `readJson` helper; missing/malformed → `[]` (never throws — same discipline
  as `readDirectoryJsonItems`).
- Include records where `status === 'active'` AND (`valid_until == null` OR
  `valid_until > Date.now()`); cap candidate pool at 20 records sorted by
  `created_at` desc.
- Item shape: `{id: 'record:'+record.id, type: 'record', content: {recordType: record.type, text: record.text, projectId: record.project_id, updatedAt: record.created_at}}`.
- `buildPreviousContextSnippet` new branch (before the `user` fallback):
  `[<recordType>] <text>` truncated ~120 chars.
- `buildPreviousContextSnapshot` project filter: `record` items count when
  `content.projectId == null || content.projectId === projectId`.
- Bump the `buildCompactMachineKey('route-memory-v1', …)` literal to
  `'route-memory-v2'`.
- After editing the working copy, `cp` it over the template mirror (the two
  files are byte-identical today — `ls -l` shows same size 148935); parity is
  enforced by `tests/consistency/cliAndMirrorSafety.test.js` and
  `tests/integration/packageArtifact.test.js`.

## Progress

- 2026-09-20 · milestone: planned · last-green: n/a · files: (none yet) · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | v2 active repo-scoped record joins the pool | `listMemoryItems`-level output (via `routeTask` or internal seam) includes `record:mem_xxx` item with `recordType`/`text` | tmp root, `v2/records.json` with 1 active record, prompt tokens matching `text` |
| 2 | unit | snippet renders `[<recordType>] text` | `previous-context` line contains `[project_rule] <text>` (≤120 chars) | same fixture, matching query |
| 3 | edge | malformed `records.json` (invalid JSON / wrong shape) | ignored — route succeeds, v1-only output, no throw | tmp root with `records.json` = `not json` |
| 4 | edge | empty v2 store `{schemaVersion:2,records:[]}` | identical output to pre-change (v1 path only) | empty records array |
| 5 | boundary | 25 active records → pool capped at 20 newest by `created_at` | only top-20 newest eligible | fixture with 25 records |
| 6 | filter | `status:'archived'` / expired `valid_until` / foreign `project_id` | excluded from candidates | mixed-status fixture |
| 7 | regression | mirror parity | `templates/…/route-task.mjs` === working copy bytes | after edit |

## Test Files

- `tests/handoff/cycle31/route-memory-v2.test.mjs` — new; pattern per
  `tests/index/skillRouterLiveness.test.js` (`import('templates/.claude/ukit/index/route-task.mjs')`,
  tmp-dir fixture roots).

## Verification Commands

```bash
yarn test tests/handoff/cycle31/route-memory-v2.test.mjs
yarn test tests/index/skillRouterLiveness.test.js tests/index/taskRouting.test.js tests/index/indexCoreParity.test.js
yarn test tests/consistency/cliAndMirrorSafety.test.js
diff -q .claude/ukit/index/route-task.mjs templates/.claude/ukit/index/route-task.mjs
```

(No lint/typecheck script exists — see PLAN §5.)

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED → GREEN evidence pasted).
- [ ] Không regression ở suite liên quan (index/consistency suites green).
- [ ] Working copy and `templates/` mirror byte-identical (`diff -q` clean).
- [ ] Missing/empty/malformed v2 store produces zero behavior change vs today.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: v2 record schema `{id, type, scope, text, status, valid_until?, project_id?, created_at}` from `.ukit/storage/memory/v2/records.json` (SPEC §8)
- Produces: `(none)` — runtime lane only; emits item `{id:'record:'+…, type:'record', content:{recordType,text,projectId,updatedAt}}` into the existing previous-context pipeline

---

## Discussion

(chưa có comment)

---

<!--
Executor Report: append below this divider. Header must include
EXECUTOR_TOOL / EXECUTOR_MODEL / EXECUTOR_SUBAGENT / RED_OUTPUT (FR-013).
-->
