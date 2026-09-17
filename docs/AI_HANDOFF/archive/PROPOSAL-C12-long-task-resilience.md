# PROPOSAL — C12: Long-task decomposition + anti-hang resilience

Status: PROPOSAL (research output — nothing here is implemented yet)
Date: 2026-09-12 · Origin: user request "nếu task mà chạy dài thì có thể cắt nhỏ thêm. làm sao đừng có timeout hay treo"
Feeds: next handoff cycle (C12) if approved

## §1 Problem

Two failure modes bite when a single task/agent-run runs long:

1. **Turn death loses work.** One executor turn = all-or-nothing. Evidence from C11: a
   streaming request stalled ~300s and died on `StreamIdleTimeoutError`; the non-streaming
   retry returned HTTP 200 with an 888-byte gateway JSON envelope (not an Anthropic Message,
   no `request-id`) — turn dead, no further retry. Anything an in-flight agent had not yet
   written to disk was lost with it.
2. **Silent hangs.** A turn that produces no output and no stop looks identical to a stall
   (C9 already established "no-output turn end is a defect" as a rule; enforcement status is
   part of the code survey in §3).

## §2 What 2.3.16 already fixed (network layer — shipped this cycle)

- `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK='1'` — kills the dead-end retry path
  (failure mode 1's "no further retry").
- `CLAUDE_STREAM_IDLE_TIMEOUT_MS='600000'` — stream watchdog 5 min → 10 min.
- `ukit doctor --gateway` — detects a buffering/broken gateway **before** work starts.
- `docs/GATEWAY.md` — the 3-requirement contract for gateway operators.
- Reviewer live-corroborated: real gateway returns 200 `type:message` on the fixed probe.

These mitigate the *network* causes. They do **not** help when a task is simply too big:
a 40-minute executor run still holds 40 minutes of unsaved reasoning in one turn.

## §3 Existing machinery (code survey complete — file:line verified)

**Hard-enforced today:**
- `.claude/hooks/context-hardcap-gate.sh` — PreToolUse(Edit|Write|Bash) exit-2 refusal at
  `compact.hardCapTokens`, with bounded grace (`hardCapGraceCalls`=10 per over-cap episode,
  resets only on real compaction). **This is the proven enforcement pattern to copy.**
- `.claude/hooks/completion-gate.sh` → `.claude/ukit/runtime/execution-ledger.mjs`
  `--evaluate-stop` (Stop event): write/verification evidence gate, `MAX_CONTINUATIONS=6`
  with a **visible** systemMessage on cap-out (execution-ledger.mjs:15, :813, :963-969),
  map-impact/find-cause valves (:779-792, :757-768), gate-minted blockers always
  user-visible (:717-730), vibecode bypass + one recovery turn (:713-714, :949-961).
- Per-hook self-deadlines only: `handoff-resume.sh:35-36` (3s), `hook-chain-runner.mjs:45-50`
  (4s/chain), settings.json hook timeouts 4-10s.
- `src/core/gatewayResilienceEnv.js:25` — 10-min stream watchdog (2.3.16).
- `src/core/gatewayProbe.js:176,285` — AbortController probe timeout; `src/core/fileOps.js:192-236`
  file-lock wait. Neither is a task budget.

**Advisory-only (config strings with zero runtime consumers — verified):**
- `orchestration.stepBudgets`/`maxSteps` (runtimeConfig.js:238-242) and
  `orchestration.escalation`/`debugLoopThreshold` (runtimeConfig.js:153-155) are generated
  into `.ukit/storage/config.json` explicitly as "Gợi ý" (config.json:497); only consumer of
  `executionContracts.js` is config generation (runtimeConfig.js:6). **No src/ code reads
  stepBudgets, maxSteps, or debugLoopThreshold at runtime.**
- `needs_breakdown` exists only in prose (`.claude/agents/handoff-planner.md:111,203-210`,
  omp mirror, handoff-* command docs). **No code reads it** — splitting is planner
  convention, unvalidated.

**Gap confirmed: nothing anywhere measures minutes/hours on a task, agent run, or turn.**
Executors hold all work until the final report (no milestone landing), and resume exists
only at pipeline level (`RUN.md` + `handoff-resume.sh` SessionStart), not per task.

## §4 Design directions (the actual proposal)

**A. Plan-time split gate (quantitative).** Planner must demote to `needs_breakdown` any
task exceeding measurable thresholds — not vibes. Candidate criteria: >3 target files,
>8 test cases, §Verification Commands estimated >10 min (release-core alone is ~27s +
pack; use historical timings), or any "investigate X first" phrasing (that's a separate
find-cause task). Cheap: lives in the planner contract + TASK template, zero runtime.

**B. Executor milestone protocol (land-to-disk).** Executors currently hold everything
until the final report (worktrees forbid commits mid-run). Change the contract: every
~5 minutes of wall-clock OR at each natural milestone (tests RED → GREEN → verification),
the executor appends a `## Progress` entry to its task file and makes a milestone commit
on its own worktree branch (isolated; copy-back already diffs against base, so
milestone commits are free). A killed turn then loses ≤1 milestone, and the report's
RED/verification evidence accumulates on disk instead of in context.

**C. Wall-clock watchdog hook.** UKit already has hook infra for exactly this shape of
rule. A `Stop`/`PostToolUse` hook reads a per-task `started_at` timestamp and, at soft
budget, injects: "checkpoint milestone now + split remainder into TASK-0xx-b"; at hard
budget, marks the task `paused` with a resume note in the task file (mirrors `RUN.md`
cursor semantics at task granularity). Config:

```json
"handoff": {
  "taskBudgets": { "S": { "softMin": 8, "hardMin": 15 },
                    "M": { "softMin": 15, "hardMin": 30 },
                    "L": { "softMin": 25, "hardMin": 45 } },
  "milestoneIntervalMin": 5
}
```

**D. Task-level resume.** A respawned executor reads the task file's `## Progress`
section (and milestone commits) and continues from the last green milestone — same
philosophy as the `RUN.md` resume contract, one level down. `handoff-resume` hook is the
natural carrier.

**E. Scope-drift checkpoint.** C11/TASK-011 silently expanded scope (manifest validator +
diffPlan + applyPlan) and was only caught by reviewer heroics. Rule: at each milestone
the executor re-states its changed-files list; if it drifts outside `## Target Files`,
the milestone entry must say why in one line, or the watchdog nudges a split.

**F. Anti-hang at agent level.** Network layer is done (§2); remaining hang surface is an
agent that stops emitting. The C9 no-output-defect rule + completion gate already cover
turn ends; the watchdog in C covers mid-turn stalls. Keep `agentReturnMaxLines` as-is.

## §5 Recommendation for C12 (final)

Three file-disjoint tasks, one wave:

1. **TASK: task-budget validator (makes A real, wires the dead config).** New
   `src/core/taskBudgetValidator.js` + planner contract edit: validate every TASK-xxx.md
   against `handoff.taskBudgets` + split criteria (target-file count, test-case count,
   est. verification minutes, "investigate first" phrasing) → emit `needs_breakdown` as
   data, not prose. First real consumer of the "Gợi ý" budgets.
2. **TASK: executor milestone protocol (B + E).** Task template gains `## Progress`;
   feature-implementer agent contract gains: land a `## Progress` entry + worktree
   milestone commit every `milestoneIntervalMin` or at each RED→GREEN→verify milestone;
   re-state changed files each milestone (scope-drift rule); a respawn reads `## Progress`
   and continues from the last green milestone (D rides along via template).
3. **TASK: wall-clock watchdog hook (C).** New hook + execution-ledger extension reading
   a per-task `started_at`: soft budget → inject checkpoint/split instruction (advisory,
   context-window-guard style); hard budget → visible pause + resume note (hardcap-gate
   grace pattern if refusal is needed). Config: `handoff.taskBudgets` S/M/L soft/hard
   minutes + `milestoneIntervalMin`.

Rejected for C12: auto-split-and-continue at hard budget (only sensible at
`autonomy.level: free-run/vibecode`; default remains pause + resume note — user decides,
§6); rewriting completion-gate valves (they already solve the turn-level problem they
target).

## §6 Open questions

1. Budget numbers above are first-guess; acceptable defaults?
2. Milestone commits inside worktrees change the executor TDD contract slightly — OK?
3. Should the watchdog hard-budget PAUSE (safe) or AUTO-SPLIT and continue (free-run
   autonomy style)? Default proposal: pause + resume note; auto-split only at
   `autonomy.level: free-run/vibecode`.
