# TASK-001 — memoryV2 rollout flags: stages, canary opt-in, kill switch, shadow receipts, mirror

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001..FR-005, §7, §8
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Unified `off/shadow/canary/default` rollout control for the four memory
planes (eligibility/writer/index/decision) on the existing
`resolveConfigStage` machinery, plus per-project canary opt-in, a single
kill switch, bounded content-free shadow receipts, and a parity-tested
shipped mirror.

## Target Files

- `src/core/runtimeConfig.js` — memoryV2 stage keys (`eligibility`/`writer`/`index`/`decision`), `canaryProjects`, `killSwitch` in defaults + validation
- `src/core/memory/memoryFlags.js` (new) — `resolveMemoryStage`, `isMemoryPlaneLive`, `appendRolloutReceipt`
- `src/core/memory/retrieval.js` + `src/core/memory/storeV2Loader.js` — eligibility/index stage consults
- `src/core/memory/mutateMemory.js` + `src/core/memory/writeGuard.js` — writer stage consult
- `src/cli/commands/memory.js` — stage-aware guard message
- `template_project/.claude/ukit/runtime/memory-flags.mjs` (new) — self-contained mirror
- `template_project/.claude/ukit/runtime/reinject-context.mjs` + `template_project/.claude/ukit/index/route-task.mjs` — consult mirror; off/killSwitch suppresses v2 lines
- `tests/core/memoryFlags.test.js` (new), `tests/consistency/memoryFlagsParity.test.js` (new), `tests/cli/memoryCommand.test.js` (extend)

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | each plane at `'default'` | `resolveMemoryStage` → `'default'` | default config |
| 2 | edge | `writer.stage:'turbo'` | resolves `'off'` + validator error | malformed config |
| 3 | edge | killSwitch true + stage `'default'` | `'off'` for every plane | killSwitch config |
| 4 | edge | canary + unlisted projectId | `'off'`; listed → `'canary'` | canaryProjects `['p1']`, ctx `p2`/`p1` |
| 5 | edge | canary + empty canaryProjects | every project `'off'` | stage `'canary'`, list `[]` |
| 6 | unit | shadow writer | legacy result byte-identical; receipt `{plane:'writer',stage:'shadow',outcome,code,latencyBand}` appended; no record text in receipt | shadow config + write op |
| 7 | edge | receipt EACCES / >64KB | swallowed / rotated to last 200 lines | unwritable dir; pre-grown file |
| 8 | unit | `'off'` writer via CLI | `memory writer disabled by rollout stage` typed message; no store mutation | off config |
| 9 | regression | mirror parity | mirror ≡ src verdicts on shared fixtures incl. killSwitch/canary | shared fixture set |
| 10 | edge | mirror off/killSwitch | v2 memory lines omitted from reinject/route output | fixture config |

## Test Files

- `tests/core/memoryFlags.test.js` (new)
- `tests/consistency/memoryFlagsParity.test.js` (new)
- `tests/cli/memoryCommand.test.js` (extend)

## Verification Commands

```bash
yarn vitest run tests/core/memoryFlags.test.js
yarn vitest run tests/consistency/memoryFlagsParity.test.js
yarn vitest run tests/cli/memoryCommand.test.js tests/consistency/installedMirrorSync.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Flags only reduce capability; malformed → `'off'`; killSwitch absolute.
- [ ] Shadow: zero output change, zero body persist, bounded receipt.
- [ ] No `src/` import in shipped mirror; receipts carry no content fields.

## Dependencies

- (none)

## Interfaces

- Consumes: `resolveConfigStage(config, path)` from `src/core/runtimeConfig.js`; `VALID_ROUTE_STAGES`; `projectIdentity` projectId shape (W1).
- Produces: `resolveMemoryStage(config, plane, {projectId?}) -> 'off'|'shadow'|'canary'|'default'`; `isMemoryPlaneLive(stage) -> boolean`; `appendRolloutReceipt(root, receipt) -> Promise<void>`; config keys `memoryV2.{eligibility,writer,index,decision}.stage`, `memoryV2.canaryProjects`, `memoryV2.killSwitch`; mirror `memory-flags.mjs` `resolveMemoryStage` same signature. TASK-003/004 rely on these.

---

## Discussion

(chưa có comment)

---

## Executor Report

- Status: `pending_review`
- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer
- Date: 2026-09-25

### Implemented

- `runtimeConfig.js`: `memoryV2.{eligibility,writer,index}.stage='default'`,
  `decision.stage='off'`, `canaryProjects:[]`, `killSwitch:false` in defaults;
  optional-but-validated keys (stage enum / boolean / string-array).
- `src/core/memory/memoryFlags.js` (new): `resolveMemoryStage`,
  `isMemoryPlaneLive`, `latencyBandForMs`, `appendRolloutReceipt` (64KB
  rotate → last 200 lines, whitelisted fields only, errors swallowed).
- Consumers: `queryV2Records` consults `eligibility` ('off'→legacy lane,
  'shadow'→measure+receipt+legacy output); `search` consults `index`
  ('off'→scan, 'shadow'→indexed probe discarded + receipt); `mutateMemory`
  consults `writer` ('off'→`{status:'disabled',reason:'rollout-stage'}`,
  'shadow'→same write + receipt); `writeGuard` denies on writer 'off' when a
  memoryV2 block exists; CLI prints `memory writer disabled by rollout stage`.
- Mirror `runtime/memory-flags.mjs` (self-contained, no src/ imports);
  `reinject-context.mjs` + `route-task.mjs` gate `listMemoryV2RecordItems`
  (exported) on the eligibility verdict — 'off'/killSwitch suppresses v2
  lines; shipped defaults merged so absent config keeps the lane live.
- Decision plane: stage key shipped 'off', no consumer (documented, SPEC §3).

### Verification

- `vitest run tests/core/memoryFlags.test.js` → 13/13 PASS
- `vitest run tests/consistency/memoryFlagsParity.test.js` → 22/22 PASS
- `vitest run tests/cli/memoryCommand.test.js` → new rollout test PASS;
  5 failures identical to main (pre-existing, verified on main worktree)
- `vitest run tests/consistency/installedMirrorSync.test.js` → PASS
- Regression: memoryRetrieval/mutateMemory/writeGuard/memoryV2/
  memoryLifecycle/memoryMigration/userMemory/memoryWritersGuard/
  memoryPolicyParity/memoryFreshnessParity/memoryWriteGuard/
  memoryScopeBinding → PASS; memoryLoaderStates 4 failures identical to
  main (pre-existing); configDocsSync fails on missing worktree
  `.ukit/storage/config.json` (environment, not code).

---

## Fix Round 1

- Date: 2026-09-25
- Blocking finding: writer canary unreachable — `mutateMemory.js` and
  `writeGuard.js` called `resolveMemoryStage(config, 'writer')` without
  `projectId`, so `writer.stage:'canary'` resolved `'off'` for every project.
- Fix: `mutateMemory` resolves the stable projectId via
  `resolveProjectIdentity(projectRoot, { homeDir: target.homeDir, mint: false })`
  (no mint side-effect; failure → `null` → deny-by-default) and threads it into
  both `resolveMemoryStage` and `guardWritePayload(p, { config, projectId })`.
  `guardWritePayload` accepts a `projectId` option and forwards it.
- Test: `tests/core/memoryFlags.test.js` — "writer canary admits the opted-in
  projectId and denies others" (registry-bound project admitted; unbound
  project denied; guard-level parity for listed/unlisted/absent projectId).
- Verify: `vitest run tests/core/memoryFlags.test.js` → 14/14 PASS;
  `memoryFlagsParity` 22/22 PASS; `installedMirrorSync` PASS;
  `writeGuard`/`mutateMemory` suites PASS; `memoryCommand` 5 failures
  byte-identical to main (pre-existing).
- Changes left UNCOMMITTED.

---

## Reviewer Verdict (Round 2)

- Date: 2026-09-25
- VERDICT: APPROVED
- REVIEWER_MODEL: devin/swe-2 (code-reviewer, LoudChameleon)
- EXECUTOR_MODEL: devin/swe-2 — same as reviewer; standing Model-Tier Guard
  Override (PLAN.md §Model-Tier Guard Override, OVERRIDE_APPROVED_BY: human)
  recorded and applied.
- VERIFICATION_RERUN: `yarn vitest run tests/core/memoryFlags.test.js
  tests/consistency/memoryFlagsParity.test.js
  tests/consistency/installedMirrorSync.test.js` → 40/40 PASS (14+22+4);
  `tests/core/writeGuard.test.js` + `tests/core/mutateMemory.test.js` →
  23/23 PASS; `tests/cli/memoryCommand.test.js` → 49 pass / 5 fail, the
  identical pre-existing baseline on main, unrelated to this diff.
- BLOCKING RESOLVED: `mutateMemory.js:117-121` resolves projectId via
  `resolveProjectIdentity(root, { homeDir, mint:false })` (failure → `null`
  → deny-by-default) and threads it into
  `resolveMemoryStage(config,'writer',{projectId})`; `mutateMemory.js:127`
  forwards it to `guardWritePayload(p,{config,projectId})`;
  `writeGuard.js:58,66` accepts and forwards `projectId`. Canary now admits
  the opted-in project and denies unlisted/absent; `mint:false` keeps
  unregistered roots denied (projectId null → 'off').
- FINDINGS: none new. Round-1 blocking finding verified fixed in source and
  covered by the new canary test (admitted/denied/guard-level parity).
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C62 precedent). Reviewer independently re-ran Verification Commands.
