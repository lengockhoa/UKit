# TASK-016 — memory-canary: timeout+SIGKILL on corpus spawn (C79-22, ST-004 note)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-022, ST-004
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`memory-canary.mjs` spawns its corpus child with no timeout/kill — a hung child parks the canary forever (the sole real violation behind the `scriptsToolchain` case-2 audit failure). Add `timeout` + `SIGKILL`, matching the update.js:20-24 rationale (SIGTERM on a signal-ignoring child can wedge; SIGKILL returns ~immediately).

## Target Files

- `scripts/bench/memory-canary.mjs:94` — `spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 120_000, killSignal: 'SIGKILL' })`.
- `tests/audit/scriptsToolchain.test.js` — verify case 2 now counts this call site as bounded (re-pin the window regex ONLY if it miscounts the legitimate `timeout:` option — ST-004 note; expected: no test change needed once FR-022 lands).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | corpus child exits 0 promptly | canary proceeds, recordsPath/manifest returned | normal corpus gen |
| 2 | regression | corpus child hangs (sleep-forever script) | spawnSync killed at timeout (ETIMEDOUT/err.signal SIGKILL); canary surfaces failure, does not hang | injected slow/hung child |
| 3 | edge (audit repin) | scriptsToolchain case-2 window scan | memory-canary call site counted as bounded | run audit test as-is |

## Test Files

- `tests/audit/scriptsToolchain.test.js` — cases 2/3 verified by the existing audit harness (file exists; source-level assertions cover the spawn site).

## Verification Commands

```bash
yarn vitest run tests/audit/scriptsToolchain.test.js tests/audit/memory.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Hung corpus child can never park the canary (SIGKILL at 120s).
- [ ] scriptsToolchain case-2 green with the call site bounded.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `spawnSync` timeout/killSignal options (Node stdlib).
- Produces: `buildCorpus`/canary flow unchanged except bounded child lifetime.

---

## Discussion

(chưa có comment)
