# Test suite review plan (speed by construction)

Owner directive: test slowness is largely a writing problem. This plan reviews the entire suite, in waves ordered by time saved. Hard rule: never delete tests, never weaken assertions.

Inputs: `docs/release/test-speed-inventory.md` (regenerate: `node scripts/audit/test-speed-inventory.mjs --timing <report dir> --json inv.json --md docs/release/test-speed-inventory.md`), research `FULLSUITE-SPEED` (1074 files, 16.8k tests, wait-bound). Rules: `testing-quality/references/fast-tests.md`. Continuous improvement program (P1-P4, metrics, status): `docs/plans/TEST-SKILL-PROGRAM.md`. Related, not duplicated: `docs/design/FAST-TESTS-GUIDE.md` and the per-file time-budget ratchet in `test-batches.mjs audit` (branch v5/wp16-fasttests, which converts the 8 slowest files first).

## Baseline (inventory, 1073 timed files, 3023 s)

| scope | measured s | est. saveable s |
|---|---:|---:|
| Wave 1: top 20 by time | 1434 | 1053 |
| Wave 2: files 21-100 | 851 | 472 |
| Wave 3: remaining ~950 | 738 | 300 (426 flagged files) |

Saveable is a heuristic (see script factors); real gains are measured per file by the proof step.

## Waves

- **Wave 1 (top 20, ~47% time).** One file per task, hand-converted. Wave 1 includes the 8 files owned by wp16; those are skipped here and only verified against the ratchet. Target budget per file: <= 25% of current time, floor of 1 boundary e2e per hook.
- **Wave 2 (files 21-100, ~28% time).** Batched by directory (hooks, cli, integration, index) with a common fixture helper per directory. Target: <= 40% of current time.
- **Wave 3 (rest, by anti-pattern).** Grouped by flag instead of by file: (1) sleep/Atomics (68 files) - fake timers; (2) env-no-restore - stubEnv/options; (3) spawn-in-loop; (4) oversized - split by behaviour; (5) per-test git init/copy. Files with no flag and < 1 s are only re-measured. Target: no file above its size's case or time budget (single table: `template_project/.claude/skills/testing-quality/SKILL.md` § Sizes and budgets) without a recorded exception.

## Conversion patterns (per anti-pattern)

| anti-pattern | conversion |
|---|---|
| spawn per test / in loops | import and call the entry function with explicit stdin/env/cwd; keep <= 2 boundary e2e per hook |
| `ukit install` / template cpSync per test | one snapshot in `beforeAll` (or cached dir), `cpSync` per test, read-only reuse where possible |
| `git init` per test | template repo once, copy |
| real sleeps / `Atomics.wait` | `vi.useFakeTimers()`, or event/condition wait with deadline |
| polling loops | await event; 5-10 ms poll with hard deadline |
| `process.env` mutation | pass env/options; else `vi.stubEnv` + `unstubAllEnvs` in `afterEach` (also unblocks the threads pool) |
| oversized file | split by behaviour; total case count unchanged |

## Proof per file (required in the PR/commit body)

1. Case count after >= before (parametrize expanded); list of old assertion -> new assertion mapping (no assertion dropped or loosened).
2. Mutation check: flip the guarded production behaviour, converted test must fail; record which mutation.
3. Wall time: before and after, median of 3 single-file runs (`npx vitest run <file>`), same machine state.
4. `test-batches.mjs audit --changed` PASS; per-file budget recorded and only ratcheted down.
5. Boundary e2e kept for every spawn-converted hook/command.

## Parallel lanes

At most 6 worktrees, one branch each (`v5/tsr-<wave>-<lane>`), disjoint file sets so merges never conflict: lanes by directory (hooks, cli, integration/e2e, index+core, consistency+docs, misc). Each lane runs only single-file vitest; no lane runs the full suite. A lane lands via ordinary review; shared fixture helpers go in `tests/helpers/` and are added by the first lane that needs them, others rebase.

## Acceptance

- Release gate wall time (full test phases) drops by at least the wave-1+2 measured savings, verified with one `release:verify` run after each wave and compared with the same-machine baseline (3023 s summed file time; 3422 s runner wall).
- Per-file budgets: no file in a converted wave exceeds its target; the ratchet blocks regressions; re-generated inventory shows the flagged-file count and flagged seconds falling each wave.
- Total case count never lower than baseline (16.8k), no skipped or deleted tests, audit PASS.
