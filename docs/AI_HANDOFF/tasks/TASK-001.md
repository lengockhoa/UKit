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
