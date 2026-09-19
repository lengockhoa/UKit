# TASK-011 — CLI surface `ukit code` + `ukit index status|doctor` + bench skeleton

- Status: `done`
- Size: `L`
- Owner: `executor-agent`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §7, §10, §11
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Expose the plane through the CLI: new `ukit code peek|search|context|impact` command, `ukit index status|doctor` subcommands, and the gold-task benchmark harness skeleton (SPEC §10–§11).

## Target Files

- `src/cli/commands/code.js` — NEW: `runCode({projectRoot,argv})` dispatching `peek|search|context|impact`; `--json` prints raw packet, default prints `packetToText`; `peek` uses compiler depth L0 + file outline; `impact` uses retriever impact mode.
- `src/cli/commands/indexTools.js` — MODIFIED: add `status` (prints freshness identity/snapshot/stale + artifact ages) and `doctor` (guardLevel + schema checks; exit non-zero when `recommendedLevel >= L2`).
- `src/cli/index.js` — MODIFIED: route `code` → `runCode`.
- `scripts/bench/goldTasks.json` — NEW: 5 seed cases `{id,prompt,expectedMode,expectedAnchors,maxTokens}` covering none/peek/targeted/impact/explore.
- `scripts/bench/runGold.mjs` — NEW: runs `routeTask`+`compileContext` per case, prints scorecard, exit 0 on all-pass.
- `tests/cli/codeCommand.test.js` — NEW.
- `tests/cli/indexTools.test.js` — MODIFIED: status/doctor cases.
- `tests/scripts/benchSkeleton.test.js` — NEW.

## Progress

- Implemented `ukit code peek|search|context|impact` (src/cli/commands/code.js), routed in src/cli/index.js, documented in `ukit help`.
- Added `ukit index status` (identity/snapshot/stale + artifact ages) and `ukit index doctor` (guardLevel + schema checks, exit non-zero at L2+) in src/cli/commands/indexTools.js.
- Added bench skeleton: scripts/bench/goldTasks.json (5 seed cases none/peek/targeted/impact/explore) + scripts/bench/runGold.mjs (scorecard, exit 0 on all-pass).
- Tests: tests/cli/codeCommand.test.js (new), tests/cli/indexTools.test.js (+4 status/doctor cases), tests/scripts/benchSkeleton.test.js (new).

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `ukit code peek src/cli/index.js` prints outline; `--json` yields valid packet | stdout has symbols / `validatePacket` ok | fixture project with index |
| 2 | edge | `ukit code context "x"` on dir without index → prints packet with `omitted` index-missing, exit 0 | graceful output | no `.cache/index/` |
| 3 | edge | `ukit code bogus` → help + non-zero exit | error path | — |
| 4 | unit | `ukit index status` prints identity/headSha/stale; `ukit index doctor` exit 0 fresh / non-zero when L2+ recommended | exit codes correct | fresh vs stale freshness.json |
| 5 | edge | `runGold.mjs` on corpus with deliberately wrong `expectedMode` → non-zero exit listing failures | fail detected | modified corpus fixture |
| 6 | regression | existing `indexTools.test.js` subcommands (build/query/context/route/verify) unchanged | green | — |

## Test Files

- `tests/cli/codeCommand.test.js`, `tests/cli/indexTools.test.js`, `tests/scripts/benchSkeleton.test.js`

## Verification Commands

```bash
yarn test tests/cli/codeCommand.test.js tests/cli/indexTools.test.js tests/scripts/benchSkeleton.test.js
node ./bin/ukit index status && node ./bin/ukit code peek src/cli/index.js && node scripts/bench/runGold.mjs
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] `ukit code --help` documents all subcommands; unknown subcommand exits non-zero.
- [ ] Bench harness prints per-case mode/anchor/budget scorecard.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-009 (memory CLI conventions), TASK-010 (`compileContext`)

## Interfaces

- Consumes: `compileContext`, `packetToText`, `validatePacket` (TASK-010/003); `guardLevel/readSnapshot` (TASK-004); `routeTask` (TASK-007); `retrieve` (TASK-008).
- Produces: CLI commands `ukit code …`, `ukit index status|doctor`; bench corpus format consumed by CI-3xx scorecard work.

---

## Discussion

(chưa có comment)


## Executor Report

- Model: executor subagent (handoff/task-011 worktree)
- Tests: `vitest run tests/cli/codeCommand.test.js tests/cli/indexTools.test.js tests/scripts/benchSkeleton.test.js` → 27/27 pass (3 files).
- Verification: `node ./bin/ukit index status` OK; `node ./bin/ukit code peek src/cli/index.js` prints packet + `## Outline` block; `node scripts/bench/runGold.mjs` → 5/5 PASS (auto-builds index when missing); `node ./bin/ukit index doctor` → exit 1 on missing snapshot (recommendedLevel L2), exit 0 on fresh seeded index.
- Notes: wrote impl + tests in same pass (no pure-red cycle recorded); `getArtifactPath` takes artifact *filename* (e.g. `meta.json`), not the `INDEX_ARTIFACTS` key — two call sites fixed accordingly. `provider.outline()` returns kind/line only; `peek` outline uses `provider.symbols()` for names.
