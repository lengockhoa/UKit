# TASK-010 — Context Compiler v1: peek→expand→read (compiler.js)

- Status: `implemented`
- Size: `L`
- Owner: `executor (handoff/task-010)`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5–§8
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Implement the Context Compiler: `peek` (L0 outline only) → `expand` (L1 anchors+relations) → `read` (L2 excerpts) detail ladder with token budgets, freshness guard integration, and Context Packet v1 output including `omitted`/`next_actions`.

## Target Files

- `src/core/codeintel/compiler.js` — NEW: `compileContext(projectRoot, task, {mode?,budget?,depth?}) → packet`. Pipeline: `routeTask` (unless mode forced) → `guardLevel` L0 → `retrieve` → budget-fitted evidence selection (drop lowest-confidence first, record drops in `omitted`) → `validatePacket`. Depth ladder: `peek`=outline, `targeted`/`explore`=+anchors+relations, `impact`=+reverse-import edges, `read`/excerpt only when `depth>=L2` or `--read` flag.
- `tests/core/codeintel.test.js` — EXTEND (created TASK-005, extended TASK-008 — earlier waves).

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `compileContext(root,'where is X?')` → packet `task_type:'explore'`, evidence within budget, `validatePacket` ok | valid packet, `budget.used<=requested` | fixture index + git repo |
| 2 | edge | `mode:'none'` → packet with empty `evidence`, `omitted` records `mode-none`; still valid | `evidence:[]`, valid | trivial prompt |
| 3 | edge | `budget:100` forces evidence drops → `omitted` entries `why:'budget'` | omitted non-empty, used≤100 | fixture with 3 candidate evidence |
| 4 | edge | stale freshness → packet `freshness.stale:true` + `next_actions` suggests `ukit index refresh` | stale flag + action | outdated freshness.json fixture |
| 5 | unit | `peek` depth emits L0 evidence only (no excerpts) | all evidence `level==='L0'` | same fixture |
| 6 | edge | `deep_flow`/`analogy` without graph/embedding lanes → `omitted` 'provider unavailable' | omitted reason present | mode forced |

## Test Files

- `tests/core/codeintel.test.js`

## Verification Commands

```bash
yarn test tests/core/codeintel.test.js tests/core/contextPacket.test.js tests/core/taskRouter.test.js tests/core/freshness.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Packet always validates against §5 contract; `budget.used` never exceeds `requested`.
- [ ] `peek→expand→read` ladder + L0–L5 levels implemented per SPEC.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-003 (packet), TASK-004 (freshness guard), TASK-007 (router + budgets), TASK-008 (retriever)

## Interfaces

- Consumes: `createPacket/addEvidence/validatePacket` (TASK-003); `guardLevel/computeIdentity` (TASK-004); `routeTask` (TASK-007); `retrieve/scanManifest` (TASK-008).
- Produces: `compileContext(projectRoot, task, {mode?,budget?,depth?}) → packet`. Used by TASK-011 (`ukit code context|peek`) and future injection lanes (CI-2xx).

---

## Discussion

(chưa có comment)

---

## Executor Report — 2026-09-19

- **Implemented**: `src/core/codeintel/compiler.js` — `compileContext(projectRoot, task, {mode?, budget?, depth?, read?, filesHinted?}) → packet`. Pipeline: `routeTask` (mode forceable via `opts.mode`/`task.flags.mode`) → `guardLevel` L0 freshness guard → `retrieve` (impact mode adds reverse-import edges) → budget-fitted selection → `validatePacket` safety net.
- **Ladder**: `peek` → L0 outline evidence only (no excerpts, anchors/relations withheld); `targeted`/`explore` → L1 + anchors + relations; `impact` → L2 + impact edges; `deep_flow`/`analogy` routed but record `omitted:{what:'graph evidence',why:'provider unavailable'}`. `read` excerpts emitted when routed `depth>=2` or `read:true` (≤40 lines / ≤4000 chars per file).
- **Budget**: token estimate = ⌈JSON bytes/4⌉ over evidence+anchors+relations; drops recorded `why:'budget'`; `budget.used` never exceeds `requested`. `mode:'none'` (or budget 0) → empty evidence, `omitted` `why:'mode-none'`, still valid.
- **Freshness**: stale snapshot → `freshness.stale:true` + `next_actions` entry `ukit index refresh — snapshot stale (repair level Lx)`.
- **TDD**: tests written red first (import of missing compiler.js failed), then implemented to green. All 6 required test cases added to `tests/core/codeintel.test.js` (14→20 tests).
- **Verification**: `vitest run tests/core/codeintel.test.js tests/core/contextPacket.test.js tests/core/taskRouter.test.js tests/core/freshness.test.js` → 4 files, 37 tests, all pass.
- **Note**: worktree vitest must be invoked as `./node_modules/.bin/vitest run --root <worktree>`; bare `yarn vitest` resolves to the main tree root.
