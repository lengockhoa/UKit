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
