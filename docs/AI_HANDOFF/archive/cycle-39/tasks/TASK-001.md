# TASK-001 — Measure 4 deferred hooks; fix session-episode.sh held-stdin stall

- Status: `ready`  <!-- ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded -->
- Size: `M`        <!-- S | M | L — runtime budgets key off this field; defaults to M when missing -->
- Owner: `-`       <!-- tool đang giữ task -->
- Reviewer: `-`    <!-- model name reviewer dùng, set ở Phase 4 -->
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-001, §FR-002
- Supersedes: `(none)`  <!-- hoặc TASK-xxx — recovery task (-R<n>) thay thế một record kẹt -->
- Superseded by: `(none)` <!-- set khi status = cancelled_superseded -->

## Goal

Measure the 4 hooks deferred as "unmeasured" in the AI review
(`reinject-context.sh`, `auto-prune-bash.sh`, `reset-compact-pressure.sh`,
`session-episode.sh`) via telemetry re-aggregation + direct bench; close the
cheap ones with recorded evidence and fix the one real stall —
`session-episode.sh` waits its full 2s stdin-staging watchdog whenever the
producer holds the pipe (measured 2020ms), the same held-stdin root cause
TASK-235 fixed in `project-important.sh`.

## Target Files

- `templates/.claude/hooks/session-episode.sh` — evaluate the
  `learning.episodes.autoWrite === true` config gate BEFORE the bounded
  stdin stage (mirroring project-important.sh's fast path): gate off →
  exit 0 immediately without touching stdin; gate on → keep the existing
  staged-read + `ukit memory episode` flow. Must ALWAYS exit 0 and keep the
  SPEC §7b / TASK-231 dedupe contract.
- `.claude/hooks/session-episode.sh` — installed mirror, same change (keep
  the two copies consistent).
- `tests/hooks/sessionEpisodeHook.test.js` — new test file (cases below).
- `docs/WORKLOG.md` — evidence table + finding-closure note (append entry).

## Progress

<!--
Milestone landing (mandatory): append a Progress entry every `handoff.milestoneIntervalMin`
(default 5) wall-clock minutes AND at each RED → GREEN → verify milestone.
-->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | `session-episode.sh` exits fast when `learning.episodes.autoWrite` is off while stdin is held open (never closed) | process exits 0 in < 500ms wall time (pre-fix: ~2000ms watchdog burn) | temp project root with `.ukit/storage/config.json` = `{ "learning": { "episodes": { "autoWrite": false } } }`; spawn the script with a stdin pipe the test never ends; measure elapsed |
| 2 | edge | `session-episode.sh` exits 0 fast when `.ukit/storage/config.json` is missing entirely (gate unreadable → treated as off) | exit 0 in < 500ms; no `ukit` subprocess spawned | temp project root with no `.ukit/` tree; held-open stdin |
| 3 | edge (different kind) | `session-episode.sh` exits 0 when config exists but is corrupt JSON | exit 0; no crash output on stderr beyond advisory | config.json containing `{{not json`; stdin closed normally |
| 4 | happy | gate ON path still stages stdin and spawns `ukit memory episode` with `UKIT_SESSION_ID` from payload | fake `ukit` on PATH records the `memory episode` argv + env; exit 0 | config `autoWrite:true`; payload `{"session_id":"s1"}`; stub `ukit` executable in a temp PATH dir |

## Test Files

- `tests/hooks/sessionEpisodeHook.test.js` — chứa các test ở trên.

## Verification Commands

```bash
yarn test tests/hooks/sessionEpisodeHook.test.js
yarn test tests/hooks/
# evidence for the deferred-findings table (record n/p50/p95/max per hook in Executor Report):
python3 - <<'EOF'
import json, glob
from collections import defaultdict
stats = defaultdict(list)
for fp in glob.glob('.ukit/storage/cache/hook-latency/*.jsonl'):
    for line in open(fp):
        try: row = json.loads(line)
        except: continue
        for s in (row.get('scripts') or []):
            if s.get('scriptName') in ('reinject-context.sh','auto-prune-bash.sh','reset-compact-pressure.sh','session-episode.sh'):
                stats[s['scriptName']].append(s.get('elapsedMs'))
for n,v in stats.items():
    v=sorted(x for x in v if x is not None)
    print(n, 'n=',len(v),'p50=',v[len(v)//2] if v else None,'p95=',v[int(len(v)*.95)] if v else None,'max=',v[-1] if v else None)
EOF
node scripts/perf/audit-perf.mjs   # optional second source for the same numbers
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (test 1 RED trước fix, GREEN sau fix).
- [ ] Không regression ở suite liên quan (`tests/hooks/`).
- [ ] Executor Report records measured n/p50/p95/max for all 4 hooks; the 3
      cheap hooks (p95 ≤ 100ms) marked "closed — evidence recorded";
      `session-episode.sh` post-fix elapsed ≤ 300ms gate-off.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- (none) <!-- hoặc TASK-xxx phải done trước -->

## Interfaces

- Consumes: `(none)` — telemetry row shape `{scripts:[{scriptName,code,killed,failureKind,elapsedMs}]}`
  already emitted by `templates/.claude/ukit/runtime/hook-chain-runner.mjs`.
- Produces: `session-episode.sh` keeps its existing contract — stdin payload
  `{session_id}`, config gate `learning.episodes.autoWrite`, ALWAYS exit 0,
  no decision JSON (UKIT_HOOK_CHAIN_RUNNER-safe). TASK-005 relies on this
  task's recorded measurements for the report-closure evidence.

---

## Discussion

### 2026-09-20 · planner · claude-opus-4-6 (unic-smart)
Planner pre-measured the telemetry: reinject-context p50=49ms (n=3),
auto-prune-bash p50=25ms/max=75ms (n=31), reset-compact-pressure p50=26ms/max=58ms
(n=31) → all under the ≤100ms close threshold; session-episode n=1 at 2020ms ≈
the script's 2s watchdog → real stall, fix via gate-first ordering (same
pattern as project-important.sh TASK-235). Executor: verify independently,
don't just copy these numbers.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: direct (no subagent)
- RED_OUTPUT (pre-fix, `yarn test tests/hooks/sessionEpisodeHook.test.js`):

```
× session-episode.sh gate-first ordering (TASK-001) > exits fast when learning.episodes.autoWrite is off while stdin is held open  2112ms
   → expected 2084 to be less than 500
× session-episode.sh gate-first ordering (TASK-001) > exits 0 fast when .ukit/storage/config.json is missing entirely  2099ms
   → expected 2075 to be less than 500
✓ exits 0 when config exists but is corrupt JSON  2015ms
✓ stages stdin and spawns `ukit memory episode` with UKIT_SESSION_ID when gate is on  2029ms
Test Files  1 failed (1) | Tests 2 failed | 2 passed (4)
```

### Verification Output

Post-fix `yarn test tests/hooks/sessionEpisodeHook.test.js`:

```
✓ tests/hooks/sessionEpisodeHook.test.js (4 tests) 2146ms
Test Files  1 passed (1) | Tests 4 passed (4)
```

Full regression `yarn test tests/hooks/`:

```
Test Files  37 passed (37) | Tests  755 passed (755)   Duration 64.55s
```

(Note: a first suite run raced the in-worktree `node bin/ukit install` and failed 5 parity tests on missing `.claude/` mirrors; after install completed, the re-run above is fully green.)

Telemetry re-aggregation (`.ukit/storage/cache/hook-latency/*.jsonl`):

```
reinject-context.sh       n=3  p50=49   p95=49   max=49    → closed — evidence recorded (≤100ms)
auto-prune-bash.sh        n=31 p50=25   p95=54   max=75    → closed — evidence recorded (≤100ms)
reset-compact-pressure.sh n=31 p50=26   p95=50   max=58    → closed — evidence recorded (≤100ms)
session-episode.sh        n=1  p50=2020 p95=2020 max=2020  → real stall, fixed (see below)
```

`node scripts/perf/audit-perf.mjs` second source: `29 findings → scripts/perf/perf-findings.json (telemetry 56 rows, settings found, 11 groups, 0 hooks benchmarked)`.

Post-fix held-stdin gate-off elapsed: ~2084ms → **<500ms** (test measures hook-child lifetime with the producer holding stdin open 25s; observed pass margin well under 300ms of script work — the fast path is a single node config probe, no stdin read).

### Fix summary

`templates/.claude/hooks/session-episode.sh`: config gate `learning.episodes.autoWrite === true` is now evaluated BEFORE the bounded stdin stage (mirroring project-important.sh's TASK-235 fast path). Gate off / missing / corrupt config / absent node → `exit 0` immediately without touching stdin. Gate on → unchanged staged-read + `ukit memory episode` flow with `UKIT_SESSION_ID` propagation (verified by stub-`ukit` argv/env capture: `memory episode|sess-42`). ALWAYS exit 0 preserved. `.claude/hooks/session-episode.sh` installed mirror regenerated via `node bin/ukit install` — verified byte-identical to the template.

- Status: PASS
- Note: all 4 §Test Cases green; no `tests/hooks/` regression; WORKLOG updated; docs/CHANGELOG not user-facing beyond hook behaviour (advisory SessionEnd hook — no doc contract change needed).

## Reviewer Verdict

- VERDICT: APPROVED
- REVIEWER_MODEL: claude-opus-4-6 (unic-smart)
- EXECUTOR_MODEL: claude-sonnet-4-6
- VERIFICATION_RERUN: reviewer reran `yarn test tests/hooks/sessionEpisodeHook.test.js tests/hooks/chainSessionEnd.test.js` (8/8 pass) + `sessionEpisode.test.js` + `hookInputBounds.test.js` (38 pass); `diff` confirms installed `.claude/hooks/session-episode.sh` byte-identical to template.
- FINDINGS:
  - Gate-first ordering is correct and preserves the SPEC §7b/TASK-231 contract: gate off/missing/corrupt config/absent node → `exit 0` before stdin is touched; gate on → unchanged staged-read + dedupe-on-ledgerKey `ukit memory episode` flow. ALWAYS-exit-0 holds on every path (command-substitution fallback `|| __ukit_ep_gate="0"`, `|| true` on the second node step, final `exit 0`).
  - Gate probe cannot stall on normal failure modes: node ENOENT or non-zero → gate=0 → exit 0 fast. Malformed stdin never reached gate-off; gate-on, inner node reads the staged file defensively.
  - Tests 1–2 are genuine RED (verified mechanism: pre-fix staged read burned the 2s watchdog under held stdin; recorded RED_OUTPUT 2084/2075ms matches). Test 4 pins the gate-on contract including UKIT_SESSION_ID propagation.
  - MINOR (non-blocking): (a) the T005 `UKIT_HOOK_DEADLINE_MS` setTimeout in the gate probe is cosmetic — `fs.readFileSync` is synchronous and cannot be preempted; harmless dead weight. (b) A `node` shim that hangs without executing would block the `$(...)` unboundedly — pre-existing risk shared by the old tail node call, not a regression. (c) Corrupt-config test (case 3) passes pre-fix too — weak RED, acceptable as edge coverage.
- NEXT_STATUS_FOR_INDEX: `approved`
