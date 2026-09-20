# SPEC — C33: UKit performance review + speed fixes

## 0. Problem

User report (verbatim): "Từ các bản fix trong vòng 10 ngày đổ lại này, AI chạy cảm giác
chậm hẳn. Không nói về chất lượng. REVIEW tính năng nào làm ukit chậm. Tạo file
docs/AI_REPORT/AI_REVIEW_BUGS_REPORT.md. Chậm cả trong HANDOFF và ngoài. TỐC ĐỘ NÀY
KHÔNG DÙNG ĐƯỢC. TÌM NGUYÊN NHÂN VÀ CẢI THIỆN TỐC ĐỘ. KHÔNG ẢNH HƯỞNG CHẤT LƯỢNG
ĐẦU RA."

Deliverables: (a) the report file, (b) measured root causes, (c) speed fixes that
preserve observable behavior.

## 1. Evidence already gathered (orchestrator + planner measurements)

### 1.1 Hook-latency telemetry (`.ukit/storage/cache/hook-latency/*.jsonl`, 28,373 rows)

Per-hook totals (ms): block-dangerous.sh n=3845 total=356,189 p50=89 p95=194;
context-hardcap-gate.sh n=2992 total=209,601 p50=68; auto-allow-bash.sh n=2577
total=174,202 p50=65; sensitive-data-guard.sh n=3701 total=170,761 p50=47;
record-execution.sh n=3564 total=155,017 p50=40; compress-output.sh n=2462
total=130,570 p50=50; hook-chain-runner n=786 total=100,999 p50=89 p95=353;
handoff-model-guard.sh n=2981 total=94,282 p50=25; project-important.sh n=199
total=90,293 p50=46 **p95=1539 max=1552**; verification-guard.sh n=1267 total=65,863;
protect-files.sh n=948 total=44,486 p95=217; skill-router.sh n=608 total=42,774;
task-watchdog.sh n=642 total=35,687 p95=224; vision-router.sh n=195 p95=235;
post-edit-verify.sh n=412; context-window-guard.sh n=195; completion-gate.sh n=113;
handoff-resume.sh n=53.

### 1.2 Hook chain structure (`.claude/settings.json`)

- PreToolUse: Read|Grep|Glob → sensitive-data-guard; Edit|Write → protect-files,
  stale-spec-guard, pre-edit-backup, skill-router, handoff-model-guard,
  context-hardcap-gate (7 hooks); Bash → auto-allow-bash, block-dangerous,
  sensitive-data-guard, handoff-model-guard, context-hardcap-gate,
  verification-guard (6 hooks).
- PostToolUse: Read|Grep|Glob → record-execution; Edit|Write → post-edit-verify,
  record-execution, task-watchdog; Bash → compress-output, record-execution.
- UserPromptSubmit (4): sensitive-data-guard, skill-router, vision-router,
  context-window-guard. Stop (1): completion-gate. PreCompact (1):
  reinject-context. SessionStart (4): project-important, auto-prune-bash,
  reset-compact-pressure, handoff-resume. SessionEnd (1): session-episode.

Each hook row = one `bash <script>` process spawn. Measured process floor:
`node` boot ≈27ms, `bash` ≈10ms; shared per-hook floor ≈36ms. End-to-end per tool
call: Read ≈127ms, Bash ≈486ms, Edit ≈550ms of pure hook overhead.

### 1.3 Existing infrastructure

`templates/.claude/ukit/runtime/hook-chain-runner.mjs` already runs a list of
scripts sequentially inside ONE node process (`argv: <payload|@file> <script...>`),
with per-child budgets, TERM→KILL process-tree reaping, failure taxonomy, and
telemetry rows. The omp bridge (`.omp/hooks/pre/ukit-bridge.js`) already routes
through it. The Claude `settings.json` path does NOT — it spawns each script
separately. This is the single largest fixable overhead.

## 2. Audit scope (FR-001)

Audit must cover, with measurements for each:

1. Hook chains per event (above) — spawn count × per-spawn floor.
2. `project-important.sh` 1.5s p95 tail — what it scans/hashes each SessionStart.
3. Recent (≤10 days, cycles C29–C32) additions on the hot path: code-intel plane
   (retriever lanes, derived index artifacts), feedback/learning hooks
   (session-episode, record-execution), skill-router per-prompt work,
   output-compression, stop-coordinator/watchdog.
4. `record-execution.sh` triple-fire per PostToolUse (once per matcher group) —
   confirm whether each fire does full work or early-exits.
5. Index/router helpers invoked per prompt (`query-index.mjs`, route-task,
   resolve-context) — cold-start cost.
6. Anything else the audit measures as >50ms p50 on a per-call or per-prompt path.

Audit output: machine-readable findings at
`docs/AI_REPORT/perf-findings.json` — `{generatedAt, findings:[{id, area, evidence,
p50/p95/totalMs, rootCause, fixTask, status}]}` — plus a human-readable draft
section list for the report.

## 3. Fix contract (FR-002, FR-003)

Every fix MUST preserve observable behavior:

- Hook verdicts (allow/deny/ask/block decisions and their stdout payloads) identical.
- Gate decisions (sensitive-data, protect-files, block-dangerous, context gates)
  identical — fail-closed posture preserved.
- Telemetry still written (hook-latency rows, execution ledger, output-history).
- No hook silently skipped: same set of scripts runs per (event, matcher) pair.

Speed may come from: fewer process spawns (chain-runner consolidation), caching
(mtime/content-keyed), lazy/deferred work, early-exit fast paths, parallelism only
where ordering is not semantically required.

### FR-002 — PreToolUse/PostToolUse chain consolidation

Route each settings.json hook group through `hook-chain-runner.mjs` (one node
process per group instead of N bash spawns). Applies to
`templates/.claude/settings.json` AND the installed `.claude/settings.json`
(byte-parity rules for shipped templates still apply — check parity tests).
Chain-runner must emit the same per-script telemetry rows it already does.
If the runner lacks a capability settings.json relies on (e.g. matcher semantics —
matchers stay in settings.json, runner only replaces the per-group script list),
extend the runner minimally; do NOT reimplement it.

### FR-003 — project-important.sh fast path

Cache/memoize its per-session work (keyed on PROJECT_IMPORTANT.md mtime+size or
content hash) so repeat SessionStart/invocations skip the 1.5s tail. First-run
behavior unchanged; cache invalidation on file change must be exact.

## 4. Report contract (FR-004)

`docs/AI_REPORT/AI_REVIEW_BUGS_REPORT.md` (user-corrected path). Sections:

1. Summary — what was slow, what was fixed, headline before/after numbers.
2. Method — telemetry source, measurement commands, dates.
3. Findings table — every audited area with measured cost and verdict
   (fixed / not-a-bug / deferred-with-reason).
4. Root causes — per finding, evidence-linked.
5. Fixes applied — what changed, why behavior is preserved.
6. Before/after — per-call overhead numbers measured the same way both times.
7. Remaining risks / not fixed.

## 5. Verification contract (FR-005)

- `yarn test` green (full suite as regression net).
- Hook verdict parity: for a representative matrix (Read, Edit, Bash×{safe,dangerous,
  secret-bearing}), the consolidated chain produces identical allow/deny output to
  the pre-change chain. Test via direct invocation of both paths on fixtures.
- Before/after timing: same measurement method as §1 (spawn count + wall time per
  tool-call simulation) recorded in the report.
- `project-important.sh`: first run unchanged; second run <200ms; mtime change
  re-runs fully.

## 6. Out of scope

- Output quality/model behavior changes.
- Removing hooks or gates (security posture is frozen).
- omp bridge internals (already consolidated).
- npm release (report + fixes only; release decision stays with user).
