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
- 2026-09-20 · milestone: RED → GREEN verified · last-green: node --test route-memory-v2 7/7 · files: .claude/ukit/index/route-task.mjs, templates/.claude/ukit/index/route-task.mjs, tests/handoff/cycle31/route-memory-v2.test.mjs · drift: none (diff -q clean)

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

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-haiku-4-5-20251001
EXECUTOR_SUBAGENT: feature-implementer

RED_OUTPUT (pre-implementation, `node --test tests/handoff/cycle31/route-memory-v2.test.mjs`):
```
not ok 1 - v2 active repo-scoped record joins the pool
not ok 2 - snippet renders [<recordType>] <text> (≤120 chars)
ok 3 - malformed records.json is ignored — route succeeds, no throw
ok 4 - empty v2 store is identical to a missing one (v1 path only)
not ok 5 - 25 active records → pool capped at the 20 newest by created_at
not ok 6 - archived, expired, and foreign-project records are excluded
ok 7 - template mirror is byte-identical to the working copy
# tests 7
# pass 3
# fail 4
```

Verification Output:

```
$ yarn test tests/handoff/cycle31/route-memory-v2.test.mjs
$ vitest run tests/handoff/cycle31/route-memory-v2.test.mjs
 RUN  v2.1.9
filter:  tests/handoff/cycle31/route-memory-v2.test.mjs
exclude:  ... **/tests/handoff/** ...
No test files found, exiting with code 1
(structural — vitest.config.js excludes tests/handoff/**; convention per
cycle7/cycle12 tests is plain node:test scripts run via node --test)

$ node --test tests/handoff/cycle31/route-memory-v2.test.mjs   # canonical runner for this lane
ok 1 - v2 active repo-scoped record joins the pool
ok 2 - snippet renders [<recordType>] <text> (≤120 chars)
ok 3 - malformed records.json is ignored — route succeeds, no throw
ok 4 - empty v2 store is identical to a missing one (v1 path only)
ok 5 - 25 active records → pool capped at the 20 newest by created_at
ok 6 - archived, expired, and foreign-project records are excluded
ok 7 - template mirror is byte-identical to the working copy
# tests 7
# pass 7
# fail 0

$ yarn test tests/index/skillRouterLiveness.test.js tests/index/taskRouting.test.js tests/index/indexCoreParity.test.js
 ✓ tests/index/skillRouterLiveness.test.js (11 tests) 2704ms
 Test Files  3 passed (3)
      Tests  97 passed (97)

$ yarn test tests/consistency/cliAndMirrorSafety.test.js
 ✓ tests/consistency/cliAndMirrorSafety.test.js (4 tests) 2ms
 Test Files  1 passed (1)
      Tests  4 passed (4)

$ diff -q .claude/ukit/index/route-task.mjs templates/.claude/ukit/index/route-task.mjs
(no output — byte-identical)

Extra parity check (named enforcer in task notes):
$ yarn test tests/integration/packageArtifact.test.js
 Test Files  1 passed (1)
      Tests  11 passed (11)
```

Status: PASS

Note: two caveats for reviewer — (1) `yarn test` cannot reach `tests/handoff/**`
(structural vitest exclusion added in 72c8817); the file follows the established
`tests/handoff` plain-node:test convention and was verified via `node --test`
7/7. (2) `.claude/` is gitignored in worktrees, so the "working copy" under
`.claude/ukit/index/` was seeded by copying the template before editing, then
`cp`-ed back to `templates/` (task-prescribed direction); byte-parity asserted by
`diff -q` and test 7. Implementation detail beyond the listed notes: a `record`
branch was also added to `buildMemorySegments` (text weight 3, recordType
weight 1) — required for records to score >0 in `scoreMemoryItem`, otherwise the
v2 items could never rank into `previous-context`.

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: claude (main-session reviewer; distinct from executor)
EXECUTOR_MODEL: claude-haiku-4-5-20251001
VERIFICATION_RERUN: all green in main working tree —
  `node --test tests/handoff/cycle31/route-memory-v2.test.mjs` → 7/7 pass;
  `yarn test tests/index/skillRouterLiveness.test.js tests/index/taskRouting.test.js tests/index/indexCoreParity.test.js` → 97/97 pass;
  `yarn test tests/consistency/cliAndMirrorSafety.test.js` → 4/4 pass;
  `diff -q .claude/ukit/index/route-task.mjs templates/.claude/ukit/index/route-task.mjs` → clean (byte-identical).
FINDINGS:
- Correctness: `listMemoryV2RecordItems` matches SPEC §3/§8 — status 'active' only, `valid_until == null || > now` (mirrors validator semantics in `src/core/memory/records.js` where `<= now` is expired), pool capped at 20 newest by `created_at` before scoring. Missing/malformed store → `[]` via existing `readJson` null fallback; never throws.
- `buildMemorySegments` record branch (text w3, recordType w1) is a justified addition beyond the literal task notes — without it records score 0 and could never rank; consistent with existing segment patterns.
- `buildPreviousContextSnapshot` record filter (`projectId == null || === projectId`) matches spec; repo-global records (null project_id) correctly surface in all projects.
- Fingerprint bump `route-memory-v1`→`route-memory-v2` correctly invalidates stale cache entries.
- Minor (non-blocking): records missing `id` yield `record:undefined`; non-'active' statuses like 'stale'/'contradicted' are excluded — both acceptable since writers validate records upstream and SPEC restricts the lane to active records.
- Minor (non-blocking): `scope` (repo/branch/task/session/user) is not filtered — a session-scoped record with matching/null project_id still surfaces; consistent with task spec (only project_id filter prescribed) but worth noting for future tightening.
NEXT_STATUS_FOR_INDEX: done

## Executor Report (tier remediation — code-tier verification)

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-4-5
EXECUTOR_SUBAGENT: feature-implementer

RED_OUTPUT: n/a — remediation verification of existing implementation; no defect found. Independent code review of `acf3885` confirms: `listMemoryV2RecordItems` enforces status='active' + `valid_until == null || > now` + 20-newest cap; `record` branches in `buildMemorySegments` (w3 text / w1 recordType) and `buildPreviousContextSnapshot` project filter match spec; fingerprint bumped to `route-memory-v2`; mirror byte-identical.

Verification Output:

```
$ diff -q .claude/ukit/index/route-task.mjs templates/.claude/ukit/index/route-task.mjs
(no output — byte-identical, exit 0)

$ node --test tests/handoff/cycle31/route-memory-v2.test.mjs
1..7
# tests 7
# pass 7
# fail 0
# duration_ms 282.874292

$ yarn test tests/index/skillRouterLiveness.test.js tests/index/taskRouting.test.js tests/index/indexCoreParity.test.js tests/consistency/cliAndMirrorSafety.test.js
 Test Files  4 passed (4)
      Tests  101 passed (101)
   Duration  3.40s
```

Status: PASS

Note: code-tier co-ownership of TASK-224 implementation; original lite-tier report superseded for tier-contract purposes.

## Reviewer Verdict (round 2 — smart-tier remediation)

VERDICT: approved
REVIEWER_MODEL: claude-opus-4-5
EXECUTOR_MODEL: claude-sonnet-4-5
VERIFICATION_RERUN: PASS — node --test route-memory-v2 7/7; skillRouterLiveness 11/11; diff -q mirror clean (exit 0)
FINDINGS:
- critical: none
- important: none
- minor: (1) `record:undefined` id when record lacks `id` — acceptable, writers validate upstream; (2) `scope` not filtered — session-scoped records can surface if project_id matches/null; consistent with task spec; (3) `valid_until > now` boundary mirrors validator semantics — confirmed consistent.
NEXT_STATUS_FOR_INDEX: done
