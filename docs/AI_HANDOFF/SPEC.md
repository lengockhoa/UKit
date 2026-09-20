# SPEC — C39: AI Review Bugs Report remediation — deferred findings, residual risks, archive

Cycle: C39 · Base: main · Source: `docs/AI_REPORT/2026-09-20-AI_REVIEW_BUGS_REPORT.md` (145 lines, read in full by planner).

## 1. Problem and context

The 2026-09-20 AI review measured UKit hook overhead per tool call
(Read ≈127ms → Bash ≈486ms → Edit ≈550ms). Lane-B already fixed F1–F10 in
commit `4b843f8d` (TASK-233..236): every `settings.json` hook group now calls
`templates/.claude/ukit/runtime/hook-chain-runner.mjs --emit-verdict -` once,
with per-script `":N"` timeout suffixes preserving each hook's original
settings timeout. What REMAINS (report §7 + deferred table):

- **4 "unmeasured" hooks** — at report time no telemetry rows existed for
  `reinject-context.sh` (PreCompact), `auto-prune-bash.sh` + `reset-compact-pressure.sh`
  (SessionStart), `session-episode.sh` (SessionEnd). **Planner re-aggregated
  the live telemetry** (`.ukit/storage/cache/hook-latency/*.jsonl`, 2026-09-20):
  - `reinject-context.sh` — n=3, p50=49ms, max=49ms, all `ok` → **cheap, close with evidence**
  - `auto-prune-bash.sh` — n=31, p50=25ms, max=75ms, all `ok` → **cheap, close with evidence**
  - `reset-compact-pressure.sh` — n=31, p50=26ms, max=58ms, all `ok` → **cheap, close with evidence**
  - `session-episode.sh` — n=1, elapsed=**2020ms**, `ok` → **REAL STALL**: the
    script's bounded stdin staging (`head -c 65537` + `sleep 2` watchdog) waits
    the full 2s whenever the producer holds the pipe — same held-stdin root
    cause TASK-235 fixed for `project-important.sh` (2090ms → 14ms).
- **chain-sessionend-all** — SessionEnd entry IS already a single runner call
  (verified: `templates/.claude/settings.json` SessionEnd group = one
  `hook-chain-runner.mjs` command, `session-episode.sh:8`, outer timeout 18).
  Residual = wrapper-bash + node + child spawn floor on a once-per-session
  event. Consolidation already covers it; remaining question is whether a
  cheap trim exists or the residual is accepted with recorded evidence.
- **Residual risks** — (a) per-script `:N` suffix must equal every script's
  original settings timeout or skill-router (20s) and friends regress; the
  existing test only spot-checks two suffixes on one group. (b) chain-runner
  failure taxonomy (`timeout`/`budget-exhausted`/`output-overflow` → exit 2
  fail-closed; advisory → exit 0) is test-covered but has no
  production-facing watch: `ukit doctor` exists (`src/cli/commands/doctor.js`)
  and should surface recent non-ok chain outcomes from the telemetry files.
- **Cycle end** — the report file itself moves to
  `docs/AI_HANDOFF/archive/cycle-39/`; docs sync + version-bump decision
  (release policy: any shipped-template fix requires `npm publish` in the
  same cycle — `session-episode.sh` is a shipped template, so a bump is
  expected if TASK-001 changes it).

## 2. Goals

- **FR-001 — Measure the 4 deferred hooks.** For each of
  `reinject-context.sh`, `auto-prune-bash.sh`, `reset-compact-pressure.sh`,
  `session-episode.sh`: aggregate existing hook-latency telemetry AND run a
  direct bench (≥10 iterations of the real settings chain or the script via
  the runner). Record n/p50/p95/max in the task report. Threshold: a hook
  with p95 ≤ 100ms is closed as "cheap — evidence recorded"; anything above
  gets fixed in the same task.
- **FR-002 — Fix `session-episode.sh` held-stdin stall.** Expected fix
  (mirroring `project-important.sh` TASK-235): check the
  `learning.episodes.autoWrite === true` config gate BEFORE staging stdin —
  when the gate is off the hook exits immediately without touching stdin;
  when on, stdin staging still applies. Executor may choose a different
  mechanism if equally correct (e.g. shorter staging bound, non-blocking
  read), but the ALWAYS-exit-0 contract and the episode dedupe contract
  (SPEC §7b, TASK-231) must hold. Target: SessionEnd chain child elapsed
  p95 ≤ 300ms with the gate OFF, ≤ ~2000ms+bench only when the gate is ON
  and `ukit memory episode` genuinely runs.
- **FR-003 — Resolve `chain-sessionend-all`.** Verify the SessionEnd group
  is exactly one runner call (already true); measure the residual spawn
  cost (expect ≈40–150ms). If ≤150ms: accept, record evidence, close —
  once-per-session cost is below any user-visible threshold. Only trim
  (e.g. direct script invocation) if the change keeps per-script telemetry,
  the `:8` budget, and the fail-open posture; any trim MUST keep the
  settings-group shape the consolidation tests assert.
- **FR-004 — Regression guard for `:N` suffixes.** Extend coverage so EVERY
  script arg in EVERY settings group carries the suffix matching its
  original pre-consolidation timeout. Authoritative map (report §3 note):
  protect-files=8, stale-spec-guard=11, pre-edit-backup=8, skill-router=20,
  handoff-model-guard=8, context-hardcap-gate=8, sensitive-data-guard=8,
  auto-allow-bash=15, block-dangerous=8, verification-guard=8,
  record-execution=8, post-edit-verify=8, task-watchdog=8, compress-output=12,
  vision-router=12, context-window-guard=10, completion-gate=8,
  reinject-context=8, project-important=8, auto-prune-bash=12,
  reset-compact-pressure=12, handoff-resume=8, session-episode=8.
  Also assert each group's outer `timeout` ≥ sum of its scripts' declared
  suffixes (current values satisfy this; the test locks it in).
- **FR-005 — Doctor-facing chain-health check.** Add a `ukit doctor` check
  (new `src/core/hookChainDoctor.js` + wiring in
  `src/cli/commands/doctor.js`) that scans recent
  `.ukit/storage/cache/hook-latency/*.jsonl` rows for `hook-chain-runner`
  entries and reports: count of non-`ok` outcomes by failureKind over the
  last N rows/days, flagging `timeout`/`budget-exhausted`/`output-overflow`
  on fail-closed gates as a warning. Absence of telemetry or zero non-ok
  rows → pass/info, never a failure.
- **FR-006 — Finalize.** Docs sync (WORKLOG, STATUS if touched, CHANGELOG),
  version bump decision + `npm publish` if shipped templates changed
  (expected: yes for FR-002), move
  `docs/AI_REPORT/2026-09-20-AI_REVIEW_BUGS_REPORT.md` into
  `docs/AI_HANDOFF/archive/cycle-39/`, and update any docs that link to the
  old path.

## 3. Non-goals

- Output quality (explicitly out of scope per report §7).
- Re-measuring or re-litigating F1–F10 fixes (commit `4b843f8d`).
- Restructuring the hook-chain-runner beyond what FR-002/003 require.
- The 38 pre-existing full-suite failures (lane-A drift in
  c33ApprovalSurface/c33Guidance/omp bridge) — not this cycle's scope.

## 4. Measurements and baselines (planner-measured 2026-09-20)

| Hook | n | p50 | max | verdict |
|------|---|-----|-----|---------|
| reinject-context.sh | 3 | 49ms | 49ms | cheap — close with evidence |
| auto-prune-bash.sh | 31 | 25ms | 75ms | cheap — close with evidence |
| reset-compact-pressure.sh | 31 | 26ms | 58ms | cheap — close with evidence |
| session-episode.sh | 1 | 2020ms | 2020ms | stall — fix (FR-002) |

SessionEnd settings group: single `hook-chain-runner.mjs --emit-verdict -`
call with `session-episode.sh:8`, outer timeout 18s — already consolidated.

## 5. Task decomposition

| Task | FR | Wave | Notes |
|------|----|------|-------|
| TASK-001 | FR-001 + FR-002 | 1 | measure 4 hooks; fix session-episode stall; close cheap findings |
| TASK-002 | FR-003 | 1 | SessionEnd chain residual — verify/measure/accept-or-trim |
| TASK-003 | FR-004 | 1 | `:N` suffix regression guard, all groups |
| TASK-004 | FR-005 | 1 | doctor chain-health check |
| TASK-005 | FR-006 | 2 | docs sync + version bump + publish + archive report |

## 6. Acceptance

- All task test cases green; scoped suites (`tests/hooks/`, `tests/cli/`,
  consistency/manifest) pass with no new failures.
- `session-episode.sh` stall fixed: telemetry/bench shows SessionEnd child
  elapsed ≤300ms when the episode gate is off.
- `ukit doctor` prints a hook-chain health line; zero-row telemetry → pass.
- If `templates/` changed: `npm view @ngockhoale/ukit version` equals
  `package.json` version after the cycle's publish.
- Report file lives at `docs/AI_HANDOFF/archive/cycle-39/2026-09-20-AI_REVIEW_BUGS_REPORT.md`.
