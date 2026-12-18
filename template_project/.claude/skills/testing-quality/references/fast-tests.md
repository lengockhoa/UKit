# Fast tests by design

Slow suites are mostly a writing problem: the suite is wait-bound (spawns, installs, sleeps), not CPU-bound. These rules apply to every new or changed test file. Never delete tests or weaken assertions to gain speed. Design guide for the slowest-file conversions: `docs/design/FAST-TESTS-GUIDE.md`; per-file time-budget ratchet: `test-batches.mjs audit`. Review plan for legacy files: `docs/plans/TEST-SUITE-REVIEW-PLAN.md`.

## Mandatory rules

1. **In-process over spawn.** Import and call the hook/CLI/handler function with explicit stdin/env/cwd arguments. Keep at most 2 boundary e2e cases per hook or command (real process, real stdio, exit code) and say in the test name that it is the boundary case. No `spawnSync`/`execFileSync` inside `it.each`, loops or `beforeEach`. A hook spawn costs ~250 ms, `ukit install` ~950 ms.
2. **Shared snapshot fixtures.** Run `ukit install` / template copy / `git init` once per file (`beforeAll`) or once per run (a cached snapshot dir), then `cpSync` the snapshot per test, or reuse it read-only. Never install or init per test.
3. **No real sleeps.** `vi.useFakeTimers()` (restore in `afterEach`) or wait on a condition/event/promise (`await once(child, 'exit')`, a ready file with a 5-10 ms poll and hard deadline). No `Atomics.wait`, `await new Promise(r => setTimeout(r, N))` as synchronization, and no unbounded polling loops. A negative check ("nothing happened") uses a fake clock or an injected short window, not a real 300 ms wait.
4. **No env mutation without restore.** Prefer passing `env`/options to the function under test. If unavoidable: `vi.stubEnv` + `vi.unstubAllEnvs()` in `afterEach` (or save/restore in `afterEach`). Mutating `process.env` blocks the threads pool and leaks across files; point HOME/data dirs at a temp dir through options.
5. **Size budgets.** Case budgets per file: see the "Sizes and budgets" table in `SKILL.md`; the declared `@test-size` header picks the row (small/medium/large), a path only when there is no header. A real wait held to prove a lock or race is replaced by a gate file the test releases once the contender is observed, not a fixed sleep. Split by behaviour; never drop coverage to fit.
6. **Per-file time budget with ratchet.** Every file has a time budget; a change may lower it, never raise it without a recorded reason. Time budgets per size: see the "Sizes and budgets" table in `SKILL.md`. Run `test-batches.mjs audit --changed`.
7. **Independence.** No shared mutable state, no order dependence; each test passes alone (fixture reuse must be read-only or reset per test).

## Conversion patterns

| Anti-pattern | Convert to | Proof it still tests the same thing |
|---|---|---|
| spawn per case | in-process call + 1-2 boundary e2e | same assertions on stdout/exit/side effects |
| install per test | `beforeAll` snapshot + `cpSync` per test | one boundary test still runs the real install |
| `git init` per test | init template repo once, copy | git state asserted unchanged |
| sleep N ms | fake timers / event wait | mutation check below |
| polling loop | await the event, or 5-10 ms poll + deadline | failure path still times out |
| env set in test | pass `env` option / `vi.stubEnv` | env restored after file |
| oversized file | split by behaviour into focused files | total case count not lower |

## Proof per converted file

- Case count after >= before (parametrize expanded); map each old assertion to a new one.
- Mutation check: break the production behaviour the test guards (flip a condition) and confirm the converted test fails.
- Before/after wall time: median of 3 single-file runs `npx vitest run <file>` on the same machine state. Report both.

## How to measure

- Whole-suite timing per file: `test-batches.mjs run` report; or vitest `--reporter=json --outputFile=<f>`.
- Ranked anti-pattern + time inventory for any project (JS/TS + Python): `node .claude/ukit/index/test-speed-audit.mjs --root <dir> --timing <report>`; UKit repo only: `node scripts/audit/test-speed-inventory.mjs --timing <report dir> --md <out.md>`. Re-run after each wave.
- Single file: `npx vitest run <file> --reporter=verbose` shows per-test duration; fix the slowest case first.
