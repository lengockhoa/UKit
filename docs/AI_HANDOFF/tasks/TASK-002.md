# TASK-002 — Resolve chain-sessionend-all (SessionEnd residual spawn cost)

- Status: `ready`  <!-- ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded -->
- Size: `S`        <!-- S | M | L — runtime budgets key off this field; defaults to M when missing -->
- Owner: `-`       <!-- tool đang giữ task -->
- Reviewer: `-`    <!-- model name reviewer dùng, set ở Phase 4 -->
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-003
- Supersedes: `(none)`  <!-- hoặc TASK-xxx — recovery task (-R<n>) thay thế một record kẹt -->
- Superseded by: `(none)` <!-- set khi status = cancelled_superseded -->

## Goal

Close the deferred `chain-sessionend-all` finding: the SessionEnd settings
group is already a single `hook-chain-runner.mjs` call (verified by planner),
so the residual is only the wrapper-bash + node + child spawn floor on a
once-per-session event. Measure the residual; if ≤150ms accept and close
with evidence. Only trim (e.g. direct script invocation) if the change keeps
per-script telemetry, the `:8` child budget, and the fail-open posture — and
any trim MUST keep the installed/rendered hooks sections equal.

## Target Files

- `templates/.claude/settings.json` — SessionEnd group; edit ONLY if a trim
  is justified (expected: unchanged — accept-and-close).
- `.claude/settings.json` — installed mirror; must stay consistent with the
  rendered template's hooks section whenever the template changes.
- `tests/hooks/chainSessionEnd.test.js` — new test file (cases below).

## Progress

<!--
Milestone landing (mandatory): append a Progress entry every `handoff.milestoneIntervalMin`
(default 5) wall-clock minutes AND at each RED → GREEN → verify milestone.
-->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | SessionEnd group in `templates/.claude/settings.json` invokes `hook-chain-runner.mjs` exactly once with `session-episode.sh:8` | one runner command; arg `session-episode.sh":8` present; outer `timeout` ≥ 8 | current template settings.json |
| 2 | edge | installed `.claude/settings.json` SessionEnd group deep-equals the rendered template's SessionEnd group | `installed.hooks.SessionEnd` toEqual `rendered.hooks.SessionEnd` | rendered via `renderTemplateString` + `loadShippedCompactBudget` (same pattern as hookChainConsolidation.test.js) |
| 3 | regression | SessionEnd chain end-to-end runs `session-episode.sh` under the runner and exits 0 fail-open when the script is absent | runner exits 0 with no fail-closed gates in the group (advisory posture preserved) | runner invoked with a nonexistent `session-episode.sh` path; `--emit-verdict` mode |
| 4 | edge (measurement) | SessionEnd chain wall-time measured ≥10 iterations | recorded median ≤ 300ms on this tree (documented in Executor Report — the finding's closure evidence) | run the real settings SessionEnd command via `time`/spawnSync loop |

## Test Files

- `tests/hooks/chainSessionEnd.test.js` — chứa các test ở trên.

## Verification Commands

```bash
yarn test tests/hooks/chainSessionEnd.test.js
yarn test tests/hooks/hookChainConsolidation.test.js   # stays green
# residual-cost measurement (record median in Executor Report):
for i in $(seq 1 10); do
  /usr/bin/time -p sh -c 'echo "{\"session_id\":\"bench\",\"hook_event_name\":\"SessionEnd\",\"cwd\":\"'$PWD'\"}" | node .claude/ukit/runtime/hook-chain-runner.mjs --emit-verdict - ".claude/hooks/session-episode.sh":8 >/dev/null' 2>&1 | grep real
done
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan (`tests/hooks/`).
- [ ] Executor Report records the measured SessionEnd residual; finding
      `chain-sessionend-all` marked closed (accepted ≤150ms) OR trimmed with
      parity preserved (telemetry + `:8` budget + fail-open + settings
      consistency test green).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) <!-- hoặc TASK-xxx phải done trước -->

## Interfaces

- Consumes: runner CLI contract
  `node hook-chain-runner.mjs --emit-verdict - "<script>:<secs>"` —
  payload on stdin, verdict on stdout, exit 0/2 per emit-verdict semantics.
- Produces: `(none)` — no interface changes; finding closure evidence for
  TASK-005's archive/report writeup.

---

## Discussion

### 2026-09-20 · planner · claude-opus-4-6 (unic-smart)
SessionEnd is ALREADY a single runner call
(`templates/.claude/settings.json` lines ~170-180: one command,
`session-episode.sh:8`, timeout 18). Expected outcome is accept-and-close;
the runner+child floor (~36ms shared + node boot) on a once-per-session
event is below any user-visible bar. Trim only if measurement says
otherwise or a trivially cheap improvement exists.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
