# TASK-004 — Measure parallel-agent capacity on this machine

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 D5, §6 A10–A11

## Goal

Produce a repeatable measurement of how concurrency actually behaves on this machine, so
`handoff.maxParallelAgents` can be set from data instead of a guess. The human's answer #3 was
explicit: "Đo thật rồi mới chọn số… Do NOT hardcode a new number without measurement." This task
delivers the harness and the recorded numbers; **TASK-005 sets the config value** using them.

## Target Files

- `scripts/bench/parallel-agents.mjs` **(new)** — the harness. Lives in `scripts/`, alongside
  `scripts/release/verify-release.mjs`. It is a maintainer/dev tool, **not** a shipped asset, so it
  needs **no** `manifests/platform.full.yaml` entry and no `templates/` mirror. (This is also what
  keeps this task collision-free with TASK-002, which owns the manifest.)
- `tests/handoff/cycle7/parallel-bench.test.mjs` **(new)**.
- `docs/AI_HANDOFF/bench/parallel-agents-c7.json` **(new)** — the recorded measurement artifact.
  It lives under `docs/` (**not** `.cache/`, which is gitignored) for two reasons: it survives
  worktree copy-back, and it lets the reviewer verify the measurement by **parsing the recorded
  artifact** instead of re-running a multi-minute benchmark. No other task writes this path.

**Do NOT modify** `.ukit/storage/config.json` or `templates/ukit/storage/config.json` — both belong
exclusively to TASK-005 (PLAN §2 collision table). Report the recommended number in the executor
report; do not write it into config here.

### What is measured, and what is honestly not (PLAN §3 D5)

Wall-clock of *LLM agents* is not reproducible (token counts, server load, retries), so a script
cannot honestly benchmark it — do not pretend to. What **is** deterministic and decides whether 10
concurrent agents thrash is the machine-contention component: **N concurrent `vitest` processes**.
This machine has **14 CPUs / 103 GB RAM** (measured), and vitest self-parallelizes across cores, so
N=10 oversubscribes to roughly 140 workers on 14 CPUs.

Harness behavior:

```
node scripts/bench/parallel-agents.mjs [--levels 1,3,5,10] [--cmd "<test command>"] [--out <path>]
```
- Default levels `1,3,5,10`; default command `yarn test:release-core`.
- For each level N: spawn N concurrent runs, wait for all, record wall-clock ms.
- Compute `slowdownFactor` = level wall-clock ÷ level-1 wall-clock, and
  `perRunCost` = wall-clock ÷ N (throughput proxy).
- Track a **concurrency high-water mark** (increment on spawn, decrement on exit) so the test can
  prove the runs were genuinely concurrent rather than accidentally serialized.
- Write machine-readable JSON to `--out` (default `.cache/bench/parallel-agents.json`), including
  `cpuCount`, `levels[]`, `recommended` — the level with the best `perRunCost` that does not
  exceed a `slowdownFactor` of 2.0 — and `measurementConditions` (below).
- Record `measurementConditions`: `{ loadAvgStart: [1,5,15], loadAvgEnd: [1,5,15], startedAt,
  finishedAt, cpuCount }` from `os.loadavg()` / `os.cpus().length`. This is what makes the recorded
  number auditable *as a measurement*, not just as a number.
- Print a human-readable table to stdout.

### Measurement conditions — MANDATORY (the number is worthless without them)

This benchmark's entire premise is machine contention on 14 CPUs. Running it while sibling wave-1
agents are themselves running vitest measures the siblings, not the machine. Therefore:

1. Run the real measurement **at the wave-1 boundary** — after TASK-001/002/003 have finished and
   before TASK-005 starts. If this task finishes its own implementation first, wait; do not measure
   early.
2. Before starting, check the box is quiet: `uptime` 1-minute load average **< 2.0** and
   `pgrep -fl vitest` returns nothing. If either fails, wait and retry (up to 3 times, 2 min apart).
3. The harness records `loadAvgStart`/`loadAvgEnd` into the artifact. If `loadAvgStart[0] >= 2.0`,
   the run is **invalid** — discard it and re-measure. Test case 10 asserts the executor recorded
   these fields at all; the values themselves are checked by the reviewer against the artifact.
4. State in the executor report whether any other handoff agent was live during the run.

The default `--out` stays `.cache/bench/...` for ad-hoc use, but the recorded run writes to the
tracked `docs/AI_HANDOFF/bench/parallel-agents-c7.json` so it survives copy-back and is auditable.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `records one row per requested level` | output JSON `levels` has exactly 4 entries with `n` = 1,3,5,10, each with a numeric `wallClockMs > 0` | run with `--cmd "node -e 'setTimeout(()=>{},150)'"` and `--levels 1,3,5,10` (fast stub, not the real suite) |
| 2 | happy | `reports cpuCount and a recommended level` | JSON has `cpuCount` equal to `os.cpus().length` and `recommended` is one of the requested levels | same stub run |
| 3 | happy | `prints a human-readable table` | stdout contains a header row and one line per level, each showing the level and its wall-clock | same stub run |
| 4 | edge — concurrency | `runs at a level are genuinely concurrent` | recorded `concurrencyHighWaterMark` for level N equals N (proves no accidental serialization) | stub command that sleeps 300ms, `--levels 5` |
| 5 | edge — boundary (N > CPU count) | `handles N greater than CPU count` | `--levels 20` on 14 CPUs completes, exits `0`, reports a finite `slowdownFactor`; no hang and no unhandled rejection | sleep stub, generous timeout |
| 6 | edge — failure propagation | `a failing child command is reported, not swallowed` | exit non-zero and the level row carries `failures >= 1` | `--cmd "node -e 'process.exit(1)'"` |
| 7 | edge — malformed input | `rejects an unparseable --levels value` | exit non-zero with a one-line stderr reason; no output file written | `--levels "abc"` |
| 8 | edge — idempotency | `re-running overwrites rather than appends` | after two runs the output file parses as a single JSON object with 4 level rows, not 8 | run the stub twice with the same `--out` |
| 9 | happy | `records measurement conditions` | output JSON has `measurementConditions` with `loadAvgStart` and `loadAvgEnd` as 3-number arrays and `startedAt` < `finishedAt` (ISO strings) | stub run |
| 10 | edge — permission denied | `unwritable --out path fails loudly` | exit non-zero, one-line stderr naming the path, no partial/truncated JSON left at `--out` | `--out` inside a `chmod 0555` dir |

All 10 are RED before implementation (the script does not exist). Every case uses a **stub command**,
not the real 48-second suite, so the test file stays fast and deterministic and the reviewer can
re-run the whole file in seconds; the real-suite run is done **once** by the executor (see
Measurement Run below) to produce the recorded numbers for A11.

## Test Files

- `tests/handoff/cycle7/parallel-bench.test.mjs` **(new)** — all 10 cases. Plain `node:assert/strict`
  script per `tests/handoff/cycle4/vision-gate.test.mjs`; each case writes its `--out` into its own
  `fs.mkdtempSync` dir so `.cache/` in the repo is never touched.

## Measurement Run — executor only, run EXACTLY ONCE (reviewer: do NOT re-run)

This is the real 19-run benchmark (1+3+5+10 × `yarn test:release-core` ≈ several minutes). It is
deliberately **outside** Verification Commands, because `handoff.reviewer.rerunVerificationCommands`
is `true` (`.ukit/storage/config.json:225`) and `autonomy.autoFixRounds` is `2` — anything listed
there gets re-run by the reviewer up to three more times. Putting a multi-minute benchmark in a
latency-reduction cycle's verification list would ship the single largest verification amplification
in the repo, and each re-run would produce *different* numbers than the ones TASK-005 wrote to config.

Run it once, at the wave-1 boundary, under the conditions above:

```bash
# executor only — once. Reviewer verifies the recorded artifact instead (see Verification Commands).
uptime && pgrep -fl vitest || true          # gate: 1-min load < 2.0, no vitest running
mkdir -p docs/AI_HANDOFF/bench
node scripts/bench/parallel-agents.mjs --levels 1,3,5,10 --cmd "yarn test:release-core" --out docs/AI_HANDOFF/bench/parallel-agents-c7.json
```

Then paste the printed table into the executor report (durable copy for TASK-005).

## Verification Commands

```bash
node tests/handoff/cycle7/parallel-bench.test.mjs
node -e "const r=require('./docs/AI_HANDOFF/bench/parallel-agents-c7.json');const ns=r.levels.map(l=>l.n);if(JSON.stringify(ns)!=='[1,3,5,10]')throw new Error('expected levels 1,3,5,10, got '+ns);if(!Number.isInteger(r.recommended)||!ns.includes(r.recommended))throw new Error('recommended must be one of the measured levels');if(!r.cpuCount)throw new Error('cpuCount missing');const c=r.measurementConditions||{};if(!Array.isArray(c.loadAvgStart)||c.loadAvgStart.length!==3)throw new Error('measurementConditions.loadAvgStart missing');if(c.loadAvgStart[0]>=2.0)throw new Error('measured under load '+c.loadAvgStart[0]+' — invalid, re-measure on a quiet box');for(const l of r.levels){if(!(l.wallClockMs>0))throw new Error('bad wallClockMs at n='+l.n);if(l.concurrencyHighWaterMark!==l.n)throw new Error('level '+l.n+' was not genuinely concurrent');}console.log('recorded measurement OK — recommended',r.recommended,'on',r.cpuCount,'CPUs, loadAvgStart',c.loadAvgStart[0]);"
```

Lint/typecheck: **N/A — this project has no `lint` or `typecheck` script** (PLAN §5).
Both commands run in seconds. The second one is the reviewer's real gate: it re-parses the
**recorded artifact**, re-checks the schema, re-derives that `recommended` is one of the measured
levels, and **fails the task if the measurement was taken under load** — verification of a
measurement, without repeating it.

## Acceptance Criteria

- [ ] All 10 cases pass; `RED_OUTPUT` shows them failing before the script exists.
- [ ] The real measurement run completes **once** and the executor report pastes the full table:
      for each of N = 1, 3, 5, 10 — wall-clock ms, slowdown factor, per-run cost.
- [ ] `docs/AI_HANDOFF/bench/parallel-agents-c7.json` is committed and passes the artifact assertion
      in Verification Commands, including `measurementConditions.loadAvgStart[0] < 2.0`.
- [ ] The executor report states explicitly that no sibling handoff agent was running during the
      measurement (wave-1 boundary rule).
- [ ] The report states the **recommended `maxParallelAgents`** and the one-line reason drawn from
      the numbers (e.g. "N=5 is the last level under a 2.0 slowdown factor on 14 CPUs").
- [ ] Case 4 proves the concurrency was real (high-water mark == N), so the numbers mean what they
      claim.
- [ ] `.ukit/storage/config.json` and `templates/ukit/storage/config.json` are **unmodified**
      (`git status` shows neither) — TASK-005 owns the value.
- [ ] No `manifests/platform.full.yaml` change (dev-only tool).
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- none

## Interfaces

- Consumes: `(none)`
- Produces — TASK-005 reads both of these:
  1. `docs/AI_HANDOFF/bench/parallel-agents-c7.json` (tracked, survives copy-back) with shape
     `{ cpuCount: number, levels: [{ n, wallClockMs, slowdownFactor, perRunCost, failures,
     concurrencyHighWaterMark }], recommended: number, measurementConditions: { loadAvgStart,
     loadAvgEnd, startedAt, finishedAt, cpuCount } }`
  2. the same table pasted into this task file's executor report — the human-readable durable copy.

---

## Discussion

### 2026-08-17 · planner · claude-opus-5

Two honesty constraints on this task. → @executor @reviewer

1. **Do not claim to benchmark LLM agents.** The harness measures concurrent *test-process*
   contention, which is the reproducible part and the part that decides thrashing. Say so in the
   report. A number presented as "measured agent wall-clock" would be fiction.
2. **Do not write the config value here.** TASK-005 owns both config files. Splitting it this way is
   what lets TASK-004 run in wave 1 in parallel with TASK-003 instead of chaining behind it.

Round-1 plan review changed the shape of this task in two ways. → @executor @reviewer

3. **The 19-run benchmark left Verification Commands.** The reviewer re-runs verification (config
   `handoff.reviewer.rerunVerificationCommands: true`, `autoFixRounds: 2`), so it would have run the
   multi-minute benchmark up to three more times *and* produced numbers different from the ones in
   config. It is now an executor-only "Measurement Run", and the reviewer verifies the committed
   artifact instead. @reviewer: do **not** re-run the benchmark; re-parse the JSON.
4. **The measurement must be taken on a quiet box.** In wave 1 three sibling agents are running
   vitest on the same 14 CPUs, which would make the number noise — the exact thing the human's
   decision #3 exists to prevent. Hence the wave-1-boundary rule, the `uptime`/`pgrep` gate, and the
   recorded `loadAvgStart`, which the reviewer's assertion rejects at ≥ 2.0.

One caveat to carry into TASK-005: this harness measures N concurrent `yarn test:release-core` runs —
the very per-task workload TASK-003 removes. So the number is an upper bound on contention under the
*old* regime. Do not lower `maxParallelAgents` on this evidence alone; the existing cap's stated
rationale is the orchestrator's context window, not CPU. Say so in the report.

Supporting evidence for expecting a low number: "The Subagent Tax" (systima.ai) measured Claude Code
subagent fan-out at 2.6x–5.9x input tokens versus sequential, and **not faster on any task timed**.
Combined with 14 CPUs versus a default of 10 concurrent vitest runs, the current
`maxParallelAgents: 10` is plausibly counterproductive. But that is a hypothesis — the table decides,
not this comment. If the data says 10 is fine, report 10.

---

<!--
Phase 3 executor: append the executor-report section below this separator.
Phase 4 reviewer: append the reviewer-verdict section below that.
Exact heading names are in docs/AI_HANDOFF/RULES.md — the literal strings are omitted here on
purpose, because handoff-model-guard.sh pattern-matches them and blocks a fresh task file that
contains them before any executor has actually run.
-->

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: unic-code (claude-sonnet)
EXECUTOR_SUBAGENT: feature-implementer

### What was built

- `scripts/bench/parallel-agents.mjs` — new harness: `--levels/--cmd/--out`, spawns N concurrent
  children per level (shell command), records per-level `{ n, wallClockMs, slowdownFactor,
  perRunCost, failures, concurrencyHighWaterMark }` (high-water mark incremented on spawn,
  decremented on exit), computes `recommended` (best `perRunCost` with `slowdownFactor <= 2.0`,
  level 1 always eligible), records `measurementConditions { loadAvgStart, loadAvgEnd, startedAt,
  finishedAt, cpuCount }`, prints a human table, overwrites (never appends) `--out`, exits non-zero
  with one-line stderr on unparseable `--levels`, failing children (reported per level), or
  unwritable `--out` (no partial JSON left). Honesty note per planner comment #1: this measures
  concurrent *test-process* contention, not LLM agent wall-clock.
- `tests/handoff/cycle7/parallel-bench.test.mjs` — all 10 cases from §Test Cases, plain
  `node:assert/strict` script, fast stub commands only, per-case `fs.mkdtempSync` `--out` dirs.

### RED (before implementation — script did not exist)

All 10 cases failed. Representative excerpt:

```
  FAIL -
AssertionError [ERR_ASSERTION]: exit 0, stderr: node:internal/modules/cjs/loader:1228
  throw err;
  ^

Error: Cannot find module '/Users/lenk/DATA/WORKING/AI PROJECT/UKit/.worktrees/task-004/scripts/bench/parallel-agents.mjs'
...
  FAIL - (cases 6–10 same MODULE_NOT_FOUND / missing out-file cause)
parallel-bench: 10 failure(s)
EXIT:1
```

Full RED output is 10 × `Cannot find module .../scripts/bench/parallel-agents.mjs` (cases 1–5, 7,
8 assert on exit status; case 6 on ENOENT of the out file; cases 9–10 on stderr content).

### Verification Output

Command: `node tests/handoff/cycle7/parallel-bench.test.mjs`

```
  ok - records one row per requested level
  ok - reports cpuCount and a recommended level
  ok - prints a human-readable table
  ok - runs at a level are genuinely concurrent
  ok - handles N greater than CPU count
  ok - a failing child command is reported, not swallowed
  ok - rejects an unparseable --levels value
  ok - re-running overwrites rather than appends
  ok - records measurement conditions
  ok - unwritable --out path fails loudly
parallel-bench OK
```

Exit 0, 10/10 pass.

The second Verification Command (artifact assertion against
`docs/AI_HANDOFF/bench/parallel-agents-c7.json`) is **deferred to the orchestrator**: it requires
the real Measurement Run at the wave-1 boundary on a quiet box, which cannot be satisfied from
inside this worktree while sibling wave-1 agents are live. `docs/AI_HANDOFF/bench/parallel-agents-c7.json`
was intentionally NOT created here.

### Status

PASS

### Note

- The real Measurement Run (§Measurement Run) is **deferred to the orchestrator** per the wave-1
  quiet-box rule; no sibling-agent-quietness claim is made from inside this worktree.
- `recommended maxParallelAgents` will come from the orchestrator's boundary measurement; not
  reported here because no valid quiet-box numbers exist yet.
- `.ukit/storage/config.json` and `templates/ukit/storage/config.json` unmodified (git status
  confirms); no manifest entry (dev-only tool); no git add/commit/push performed.

### Orchestrator Note — Measurement Run blocked on environment (2026-08-17)

The boundary measurement was NOT run: the quiet-box gate could not be met. The mandated retry loop
(3 attempts, 2 min apart) measured 1-min load averages **4.40 / 5.91 / 4.65** — never below the 2.0
threshold — with `pgrep -fl vitest` clean at every attempt. No handoff agent was live (all four
wave-1 agents had finished and their worktrees were deleted). The load is chronic desktop
background: CloudMounter (~73% CPU, hours), PyCharm, VS Code helpers, Termius, Kilo — none of them
ours to stop.

Per §Measurement Run rule 3, a run started at `loadAvgStart[0] >= 2.0` is invalid, and the artifact
assertion in §Verification Commands hard-fails it. Running anyway would burn the executor-only
"exactly once" run on a number the task's own gate rejects. Therefore: harness + 10/10 stub cases
are done and green (executor report above); the real measurement is **blocked on environment**, not
on code.

To unblock (any quiet moment, e.g. after pausing CloudMounter):

```bash
uptime && pgrep -fl vitest || true    # gate: 1-min load < 2.0, no vitest
mkdir -p docs/AI_HANDOFF/bench
node scripts/bench/parallel-agents.mjs --levels 1,3,5,10 --cmd "yarn test:release-core" --out docs/AI_HANDOFF/bench/parallel-agents-c7.json
node -e "const r=require('./docs/AI_HANDOFF/bench/parallel-agents-c7.json');if(r.measurementConditions.loadAvgStart[0]>=2.0)throw new Error('invalid, re-measure');console.log('recommended',r.recommended)"
```

Then paste the table here, record `recommended`, and TASK-005 E4 can set `handoff.maxParallelAgents`
from data. Until then TASK-005 stays `ready` (its dependency on this task's measured number is
unmet); the current config value 10 remains the unmeasured default TASK-005 was told not to change
without measurement.
