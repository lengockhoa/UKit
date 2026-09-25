# TASK-004 — `decisionRuntime.vm` flag: off default + parity

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3 W2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G4-FR07, §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Wire pinned flag `decisionRuntime.vm` (default `off`) into
`src/core/runtimeConfig.js`'s existing per-key validation loop beside
`contract`/`supervisor`/`scheduler`; prove flag-absent → zero
`.ukit/storage/agent-runtime/` writes, zero behavior change, siblings
unaffected. Mirrors `flagOffSupervisor.test.js` /
`flagOffScheduler.test.js` exactly.

## Target Files

- `src/core/runtimeConfig.js` — add `vm: { stage: 'off' }` under
  `decisionRuntime` + extend validation loop
  `['contract','supervisor','scheduler']` → include `'vm'`
  (error string `decisionRuntime.vm must be an object.`).
- `tests/core/agentRuntime/flagOffVm.test.js` — new parity test file
  (mirror `flagOffSupervisor.test.js`; convention dir is
  `tests/core/agentRuntime/` — matches `flagOff`/`flagOffSupervisor`).

## Progress

(milestone entries appended by executor per template)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `buildDefaultRuntimeConfig()` ships `decisionRuntime.vm.stage === 'off'` and validates clean | off default; valid | default builder |
| 2 | edge | flag absent → `resolveConfigStage(..., 'decisionRuntime.vm.stage')` → `off`; `.ukit/storage/agent-runtime/` never created | ENOENT asserted on fresh tmp project | parity with flagOffSupervisor test 2 |
| 3 | edge | malformed stage (`'bogus'`) → validation error naming the key; resolver → `off` (never promotes) | `valid:false` + `off` | `decisionRuntime.vm: { stage:'bogus' }` |
| 4 | edge | non-object `decisionRuntime.vm` node → error `decisionRuntime.vm must be an object.`; resolver → `off` | named-key error | `decisionRuntime.vm: 'on'` |
| 5 | edge | siblings unaffected: `vm` enabled → `contract`/`supervisor`/`scheduler` still resolve `off` | sibling stages unchanged | `vm: { stage:'default' }` |

## Test Files

- `tests/core/agentRuntime/flagOffVm.test.js` — all tests above.

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/flagOffVm.test.js
yarn vitest run tests/core/runtimeConfig.test.js tests/core/agentRuntime/   # regression
```

## Acceptance Criteria

- [ ] All §Test Cases PASS (RED→GREEN with real RED_OUTPUT).
- [ ] `decisionRuntime.vm` pinned single key, `off` default,
      malformed → `off`, absent → zero files/zero behavior change.
- [ ] Sibling flags unaffected; SPEC §7 wording matches shipped key path.
- [ ] No regression; reviewer APPROVED/APPROVED-WITH-MINOR.

## Dependencies

- (none) — code-independent of W1 (config + parity fixtures only);
  placed in W2 for wave-size bookkeeping and MAY run in parallel
  with W1.

## Interfaces

- Consumes: existing `runtimeConfig` feature-stage accessors
  (`buildDefaultRuntimeConfig`, `resolveConfigStage`,
  `validateRuntimeConfig`) — files changed only at the
  `decisionRuntime` block (line ~455) and validation loop (~763).
- Produces: config key `decisionRuntime.vm` default `off` — host
  wiring gate for the VM engine (G4) and future G5 adapter cycles.

---

## Discussion

(chưa có comment)


## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- Status: `done`
- FILES: `src/core/runtimeConfig.js` (decisionRuntime.vm default `off`, validation loop +`'vm'`), `tests/core/agentRuntime/flagOffVm.test.js` (new, 5 tests mirroring flagOffSupervisor).
- RED: before edit, tests 3+4 failed — `vm` not validated (`validation.valid === true` for `stage:'bogus'` and `vm:'on'`); tests 1,2,5 already passed (absent key resolves `off`, ENOENT asserted).
- GREEN: `yarn vitest run tests/core/agentRuntime/flagOffVm.test.js` → 5/5 PASS.
- VERIFY: `yarn vitest run tests/core/runtimeConfig.test.js tests/core/agentRuntime/` → 193/193 PASS (initial single ENOENT on `.ukit/storage/config.json` was a missing gitignored runtime file in the fresh worktree; copied from main repo, then full pass).
- NOTE: `vm` is config-only here (G4-FR07 host gate); no VM engine wired — engine lands in TASK-001/002/003. Changes left UNCOMMITTED.
---
