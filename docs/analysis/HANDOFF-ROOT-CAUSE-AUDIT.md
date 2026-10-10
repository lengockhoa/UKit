# HANDOFF — Root Cause Audit (2026-10-09, UKit 3.4.29)

Audit-only. No source, hook, prompt or config was modified. Labels: CONFIRMED (direct code/probe evidence) · PROBABLE · HYPOTHESIS · NOT REPRODUCED · UNKNOWN.
Paths are under `template_project/.claude/` (root `.claude/` is a byte-identical install mirror — `cmp` verified for the 6 key files).

## 1. Executive summary

| # | Finding | Level |
|---|---|---|
| A1 | The completion ledger/Stop gate has **no handoff-intent awareness**. A `handoff-create` session is routed like any prompt; when the router lands on a mutating mode (`IMPLEMENT_MODES`) the Stop gate returns `continue:true` with "Make the smallest correct Edit/Write now; do not end after more read-only analysis". That is a deterministic push toward implementation, issued by UKit itself. | CONFIRMED (mechanism) / PROBABLE (that it is *the* cause of the observed incident) |
| A2 | The create-scope guard (C94) is the only execution-layer boundary. It covers Write/Edit/Bash of the **main-session transcript only**. Subagent tool calls, the `Agent` tool, `MultiEdit`, `NotebookEdit` are outside it. | CONFIRMED (settings matchers, guard pre-filter) / PROBABLE (subagent transcript gap — payload shape not captured) |
| A3 | Intent model is a 2-value enum (`create`/`fullstack`); `handoff-review`, `status`, `clear` classify as `null`, so a later review "inherits" an older `create` (guard stays on) — scope leakage in the *restrictive* direction. | CONFIRMED (probe) |
| A4 | `handoff-create.md` itself is correct and explicit (planning-only, stop after Step 2.5). The boundary is therefore prompt + partial hook, not a state machine. | CONFIRMED |
| B1 | `verification-evidence` warning is emitted by `evaluateCompletion` (`ukit/runtime/execution-ledger.mjs:2927`, non-gated modes; `:3002`, gated modes). | CONFIRMED |
| B2 | **The 3.4.29 `release:verify` fix is incomplete.** It makes the command mint a *receipt*, but the typed verdict derived from it is `check-only` (`TEST_RUNNER_COMMAND`, `execution-ledger.mjs:788`), and when any verdict exists it *governs* (`:2543-2551`) — `check-only` never satisfies. Probe: `release:verify`, `yarn test:release-core`, `yarn lint`, `yarn build` → `check-only`; only `yarn test`/vitest/jest → `test-verified`. | CONFIRMED |
| B3 | Read-only/planning/audit sessions routed to `review-release` (contract `completionEvidence:['verification-evidence']`, `route-resolver.mjs:241`) get the warning with no valve unless `mutationOrder===false`/`planOnly===true`. This very audit prompt routed `review-release` with `mutationOrder:true` (imperative words inside the "do NOT implement/fix" rules). | CONFIRMED (live state of this session) |
| B4 | "Stale session / old hooks" is **unlikely**: hook scripts and `execution-ledger.mjs` are re-executed from disk on every event; only `settings.json` hook *registration* is snapshotted at session start. | PROBABLE |
| — | I did **not** reproduce an actual create→implement run (no transcript of the incident available). | NOT REPRODUCED / UNKNOWN |

## 2. Current architecture (actual)

- Commands are markdown prompts: `.claude/commands/ukit/handoff-{create,implement,review,fullstack,status,clear}.md`. No code parses a "mode"; Claude Code expands the slash command into the user turn (`<command-name>` tag), omp/Codex expand the body (H1 heading first line).
- Intent is **derived after the fact** from the transcript by `ukit/runtime/handoff-intent.mjs` (`classifyHandoffEntry`, `transcriptHandoffIntent`, newest-evidence-wins, 1.2 s / 32 MiB budget, `known=false` ⇒ fail-closed). Mapping: `create→create`; `fullstack`,`implement→fullstack`; `review/status/clear→null`.
- Consumers of intent: (1) `hooks/handoff-model-guard.sh` create-scope guard; (2) `ukit/runtime/stop-coordinator.mjs` `evaluateHandoffCursor` (RUN.md cursor); (3) `hooks/handoff-resume.sh` (SessionStart banner → counts as `fullstack`). **Not** consumers: the router (`route-task.mjs`, `skill-router.sh`) and the completion ledger.
- Stop path: `completion-gate.sh` → `stop-coordinator.mjs --evaluate-stop` → merges completion lane (`execution-ledger.mjs evaluateCompletion`), watchdog, handoff-cursor lane.

## 3. Actual execution sequence (create)

```
user "/ukit:handoff-create X"
 → UserPromptSubmit: skill-router.sh → route-task.mjs   (words → executionMode + contract; NO command awareness)
     writes .claude/ukit/skill-router-state.json {routeSummary, routingContext{mutationOrder,planOnly}}
 → model follows handoff-create.md → Agent(ukit-small-task-maintainer) → Agent(handoff-planner) → Agent(code-reviewer)
 → PreToolUse (Edit|Write, Bash only): handoff-model-guard.sh
       CREATE_SCOPE_RUN=1 iff transcript_path file contains "handoff-create"; then transcriptHandoffIntent==='create' ⇒ deny-class paths/shell writes blocked
 → PostToolUse: record-execution.mjs → ledger receipts (write/verification + typed verdict)
 → Stop: completion-gate.sh → stop-coordinator → evaluateCompletion(state, ledger)
       mode ∈ IMPLEMENT_MODES & missing write/verify ⇒ continue:true "make the smallest correct Edit/Write now"
       mode review-release (not gated) ⇒ continue:false notify "UKit completion gate: missing verification-evidence"
```

## 4. Command routing / mode resolution (Issue A)

- Evidence: `route-task.mjs` handles `handoff-create` only as a *word* inside the advisor/replan classifier (`~4160-4190`) — returns `'advisor'` only when `hasPlan||hasDoc` and `!hasMutationOrder`; otherwise falls through to normal mode selection. A probe of `/ukit:handoff-create add dark mode to settings page` routed `modelTier: code`, skills `frontend, docs-quality` — i.e. a build-style route, not a planning route. (CONFIRMED; exact `executionMode` not printed by the CLI.)
- Consequence: explicit command → no deterministic planning contract. Priority order demanded by the business rules (explicit command > contract > session state > orchestrator) is **not implemented in the router or ledger**; only the guard honours it, and only for path/shell classes.

## 5. Prompt/instruction audit

- `handoff-create.md`: strong, consistent ("never implements", queued path, write scope docs/tests only, Step 2.5 then stop). No contradiction found. **Caveat:** it says "any task `ready` → stop" but `docs/AI_HANDOFF/RULES.md`/CLAUDE.md "Execution Contract: never stop after read-only steps — implement continues to Edit/Write" and session-start.md line 12 ("no done without write/verification-evidence") are global rules that apply to every session and contradict planning-only unless the router marks the turn plan-only. (CONFIRMED text; effect PROBABLE.)
- `handoff-planner.md` has `tools: Read, Edit, Write, Glob, Bash` and relies on "Do NOT implement" (line 284). Prompt-only for subagent. It also says "keep going, do not wait for confirmation" (Scope Check) — that is correct for *planning* but is the pattern an agent can over-generalise to implementation. (HYPOTHESIS)
- `handoff-fullstack.md` (840 lines) contains the "run to completion" semantics; it is a separate command and not injected into create. Cross-injection path: only via RUN.md resume banner (below).

## 6. Session / state

- No stage state machine. Intent = most recent structured transcript evidence (good, deterministic, stale-proof for the guard). RUN.md is the only persisted cursor (currently `Phase: done`).
- `handoff-resume.sh` SessionStart banner counts as `fullstack` intent (`handoff-intent.mjs` banner branches). If RUN.md is unfinished and a session is resumed/compacted, a following `handoff-create` still wins (newest). OK. (PROBABLE; covered by existing tests `handoffIntentSeparation`.)
- `handoff-review` etc. = `null` → walks back to older `create` → guard keeps blocking source edits during review-fix. (CONFIRMED probe: review/status/clear → null.) Silent fallback to fullstack: not found.

## 7. Subagent / tool permissions

- `settings.json` matchers: PreToolUse `Read|Grep|Glob`, `Edit|Write`, `Bash`. No matcher for `MultiEdit`, `NotebookEdit`, `Agent`/`Task` (grep: 0 hits in root, template, codex settings). The guard code lists MultiEdit/NotebookEdit but is never invoked for them. (CONFIRMED)
- Guard pre-filter reads `transcript_path` from the hook payload and greps it for `handoff-create`. A subagent's tool calls: payload `transcript_path` is either the parent's (guard applies) or a sidechain file (no command tag → guard skipped). Which one applies on Claude Code 2.x/omp was not captured. (UNKNOWN → required data §15.)
- Create may spawn `feature-implementer`/`bug-debugger`/`general-purpose` (all with Edit/Write/Bash) and nothing stops it except the prompt. (CONFIRMED absence of a check; exploitation NOT REPRODUCED)
- Codex: no pre-tool hooks → advisory only (documented, `HOST_CAPABILITY_MATRIX.md`).
- Guard fail-open degrade: >32 MiB transcript, 3 s deadline, unreadable transcript → write proceeds (announced). Long planning sessions are exactly the ones that grow large. (CONFIRMED by code; frequency UNKNOWN)

## 8–9. Stop hook & verification-evidence lifecycle (Issue B)

Lifecycle: `PostToolUse Bash` → `record-execution.mjs` → `applyReceiptCore` → ledger (`.ukit/storage/cache/exec-ledger/<session_id>.json`: `verificationSucceeded`, `targetedVerificationSucceeded`, `verdict`, `verdictHistory`) → Stop → `evaluateCompletion` → `requiredEvidence(state)` (route contract + riskEscalation high + recipe) → `evidenceSatisfied`.

Rules that matter:
1. `isVerificationCommand` (`:506`) decides if a Bash command is a receipt. `release:verify` is included (3.4.29, shell-terminator aware). ✔
2. If any verdict record exists, **only** a current `test-verified|live-verified` verdict satisfies (`:2543`). Booleans are ignored.
3. Verdict kind: `TEST_RUNNER_COMMAND = vitest|jest|mocha|ava|pytest | (npm|pnpm|yarn|bun)[ run] test(\s|$)` → everything else `check-only`.
4. Probe (node, regex copied verbatim): `yarn release:verify`→check-only, `yarn test:release-core`→check-only, lint/build/`node --check`→check-only, `yarn test`→test-verified. Direct `evaluateCompletion` probe with a successful `check-only` verdict: `continue:true, missingEvidence:['verification-evidence']`; with `test-verified`: satisfied. (CONFIRMED)
5. Currency: verdict stale if HEAD moved (`verdictCurrent`) unless same patch-id; a commit after verification re-opens the gate. (CONFIRMED code; incidence UNKNOWN)
6. Non-gated routes (`review-release`) cannot self-heal: message `:2927` "This mode does not auto-continue; tell the user what is unfinished." — the observed Stop warning text family.
7. Scope: ledger keyed by `session_id` + `promptKey`/`requestKey`; verdicts carry `workspaceRoot` for worktrees. No cross-session leakage found in code (CONFIRMED); behaviour on `--resume` with new session_id: UNKNOWN (needs capture).

Warning is a **true positive by current rules but a false positive by intent** when: (a) planning/audit session (no write attempted), (b) the verification that *was* run was `release:verify`/`test:*` (check-only misclassification).

Fresh vs old session: hooks load from disk per event ⇒ post-fix behaviour is live in old sessions too; therefore the persistent warning is explained by B2/B3, not staleness. Verify by capture (§15). (PROBABLE)

## 10–12. Root causes

**RC-A (P0)** — *Command authority is not carried past the transcript guard.* Explicit `handoff-create` is honoured by (i) the prompt and (ii) a path/shell guard on the main session, but not by the router (mode selection), the completion/continuation engine (which actively pushes Edit/Write), nor by Agent-tool/subagent paths. Causal chain: create run → router assigns a build-ish mode → planner finishes → Stop gate sees missing write/verification evidence → injects "make the smallest correct Edit/Write" (or the model resumes from RUN/ACTIVE "ready for executor") → agent implements; guard blocks only deny-class paths (src/, .claude/, …) so tests/docs writes and subagent writes pass. PROBABLE as the incident cause; mechanism CONFIRMED.

**RC-B (P1)** — *verdict-kind derivation ignores release gates and `test:*` scripts* (`execution-ledger.mjs:788`) so green `release:verify`/`yarn test:release-core` can never satisfy a verdict-governed gate; combined with no intent/phase-aware evidence policy (planning/review sessions inherit implementation-grade requirements). CONFIRMED.

**RC-C (P1)** — *Intent enum too small*: review/status/clear are `null` and fall through to older `create`. CONFIRMED.

## 13. Severity

P0 RC-A (contract breach, destructive scope). P1 RC-B (persistent false warning + wasted continuations), RC-C (review-fix wrongly blocked → pushes agent to shell workarounds). P2: mutationOrder false-positives on negated rules; guard degrade at >32 MiB; observability of gate decisions.

## 14. Token/perf

Proposed fixes are deterministic string/JSON checks inside hooks already spawned; zero extra LLM calls. Intent marker file read ≈ 1 small fs read per gated tool call.

## 15. Remaining uncertainties / data to collect (safe)

1. Transcript of the incident session (`~/.claude/projects/.../<id>.jsonl`): did Stop gate emit "make the smallest correct Edit/Write", or did the model self-continue? Which tool call first wrote source, and from which agent?
2. A captured PreToolUse payload from a subagent (`.ukit/storage/cache/hook-payloads/`, enable via existing payload capture): is `transcript_path` the parent's? Is `agent_id`/`agent_type` present? Same for omp bridge.
3. `executionMode`/`mutationOrder`/`planOnly` the router stamps for real `/ukit:handoff-create` prompts in Claude Code (UserPromptSubmit may deliver the typed text, not the expansion). Capture `skill-router-state.json` right after a create prompt.
4. Whether `--resume`/`--continue` changes `session_id` (ledger key).
5. Exact text of the user's Stop warning ("missing verification-evidence" ± "This mode does not auto-continue") to tell lane `:2927` vs `:3002`.

Side-effect note: probes ran `route-task.mjs` (writes route caches under `.claude/ukit/`, git-ignored; `git status` clean) and read-only node snippets.

## 16. Addendum — omp investigation and outcome (2026-10-09)

- omp does not run Claude hooks natively; `template_project/.omp/hooks/pre/ukit-bridge.js` maps omp events/tools onto the same hook scripts (`HOOK_EVENT_MAP`, `TOOL_NAME_MAP`, `mapToolName`, `runToolCall`, `runSessionStop`). Before remediation it had no mapping for `task`/`vibe_spawn`/`hub start`/multi-edit tools and `runSessionStop` called `evaluateCompletion` with no phase — omp had the same RC-A/RC-B gaps.
- Real omp tool shapes (from session JSONL): `task {tasks:[{agent,name,task}]}`, `hub {op}`, `vibe_spawn {cli,name,prompt}`.
- Remediated in shared runtime (`resolveStopPhase`, `phaseRelease`, `isTestGateCommand`, guard allow-list + phase marker) with thin adapters on each provider. Still UNVERIFIED: whether nested subagent tool calls reach the parent's hook and which `session_id` they carry; no real-provider E2E was run.

## 17. Final closure round (2026-10-10)

- **Defect 1** negated mutation lists ("do NOT implement, apply or fix") stripped in `route-task.mjs` + `skill-router.sh`; tests in `readOnlyMisroute.test.js`.
- **Defect 2** non-gated mode, no write: advisory `gateRelease:'advisory-no-write'` instead of the "missing verification-evidence" gate text; a write keeps the gate message.
- **Defect 3/4** Claude: subagent tool calls reach the parent PreToolUse hooks (29/32 observed) and share session_id. omp: a `task` subagent runs in its own session (new id, no command tag, header `parentSession`). Fix: `transcriptHandoffIntentInherited` walks the `parentSession` chain (max 3). Limit: a runtime giving a child neither shared session_id nor `parentSession` falls back to the transcript scan (fail-open with notice); alternative is a project-wide phase marker with TTL.
- **Defect 5** `task`/`vibe_spawn`/`hub start|restart` map to `Task` and hit the guard (unit-tested; live `task` observed reaching hooks).
- **Live evidence**: Claude Code (haiku) create: source Edit denied by the hook (audit row), resumed session still denied, planning Write allowed, `feature-implementer` denied. omp 18.8.7: real bridge driven with a real create-session transcript denied `edit`/`write` to `src/**` and allowed `docs/AI_HANDOFF/**`. NOT VERIFIED live: omp LLM-driven denial (task preflight/`stream_disconnected` provider errors), implement/review/fullstack live runs on either provider, Stop-hook live runs. Claude worktree-isolated `handoff-planner` cannot write into the shared checkout (environment issue, not a guard defect).
