# HANDOFF — Remediation Plan (2026-10-09)

Companion to `HANDOFF-ROOT-CAUSE-AUDIT.md`. Plan only — nothing here is implemented. Paths relative to `template_project/.claude/` (edit the template; root `.claude/` is refreshed by `ukit install`/self-install; keep mirror-parity tests green).

## 1. Objectives
1. `handoff-create` can never raise its own authority: no source edits, no implementer subagents, no UKit-generated "go implement" nudge.
2. Stop-gate warning "missing verification-evidence" fires only when it is a true positive for the session's command type, and a green `release:verify` / `yarn test:*` satisfies it.
3. Keep every quality gate; no disabling of the completion gate.

## 2–3. Architecture adjustments (minimal)
Introduce one tiny shared signal — **handoff phase** — derived by the already-existing `handoff-intent.mjs` and consumed by three existing places. No new framework, no new LLM calls.

- `handoff-intent.mjs`: extend enum `create|fullstack` → add `review` (and treat `status|clear` as `neutral`). Back-compat: existing callers test `=== 'create'` / `=== 'fullstack'`; new values are non-matching by construction.
- Completion engine: `evaluateCompletion` gets `phase` (from stop-coordinator, which already scans the transcript for the handoff lane) and applies phase policy (§T1).
- Guard: add a session-scoped **phase marker** so subagents/other transcripts inherit it (§T2), and an `Agent/Task` allow-list in create (§T3).

## 4. Tasks (each self-contained)

### T1 — P0 — Phase-aware completion policy (stop the "go implement" nudge)
- Problem: ledger/Stop gate demand write+verification and instruct Edit/Write in create sessions (Audit RC-A).
- Change: in `ukit/runtime/stop-coordinator.mjs` `evaluateCompletionPolicy`, before spawning the evaluator, call `transcriptHandoffIntent` (already imported lazily, budget 1.2 s; reuse single scan with the handoff lane — scan once, pass result to both). If `intent==='create' && known`: return a release decision `{continue:false, gateRelease:'planning-only', systemMessage:'UKit completion gate: handoff-create is planning-only; stopping after plan/tasks is complete. Implementation requires /ukit:handoff-implement or /ukit:handoff-fullstack.'}` **iff** the ledger has no source write (`writeAttempted` for non-docs) — if a source write happened, keep normal gate AND add warning "source modified during create". Planning completion evidence = `docs/AI_HANDOFF/{SPEC,PLAN}.md` + ≥1 `tasks/TASK-*.md` (or queued root) exist and `handoff-doc-validator.mjs` passes — deterministic file checks only.
- Also: `execution-ledger.mjs` continuation instruction (`:2657`) must never be emitted when phase=create (defensive; pass `phase` via ledger CLI payload field).
- Do NOT change: fullstack/implement gating, RUN.md cursor lane, watchdog lane.
- Depends on: none. Tests: `tests/hooks/stopCoordinatorPlaybook.test.js`, `tests/consistency/handoffIntentSeparation.test.js`, new `tests/hooks/createPlanningCompletion.test.js` (HC-02, SH-01). Evidence: fixture transcript with create tag + no writes → Stop allowed, message names planning-only; with source write → warning.

### T2 — P0 — Phase marker so subagents and large transcripts keep the create boundary
- Problem: guard depends on parent transcript grep; subagent sidechains / >32 MiB / timeouts fail open (Audit §7).
- Change: UserPromptSubmit (`hooks/skill-router.sh` or a small new step in `handoff-resume.sh` chain) writes `.ukit/storage/cache/handoff-phase/<session_id>.json` `{phase, ts, tag}` when it sees an exact `/ukit:handoff-(create|implement|fullstack|review)` command in the prompt payload (same exact-token regex as `handoff-intent.mjs`). `handoff-model-guard.sh`: if transcript scan is inconclusive or the payload `agent_id`/`agent_type` is present, read the marker for `session_id` (fallback `transcript_path`'s parent session). Marker beats nothing, never beats a *newer* transcript command.
- Prerequisite data: confirm payload fields (Audit §15 item 2). If subagent payloads carry a different session_id, key the marker by project + most-recent-phase with a TTL (4 h) instead.
- Do NOT change: path classification tables, `createScopeGuard=false` kill switch.
- Tests: extend `tests/hooks/createScopeGuard.test.js` (HC-04, HC-05, oversized transcript → still blocks via marker).

### T3 — P0 — Cover Agent/Task, MultiEdit, NotebookEdit under create
- Change: `settings.json` PreToolUse matchers `Edit|Write` → `Edit|Write|MultiEdit|NotebookEdit`; add matcher `Agent|Task` → `handoff-model-guard.sh`. In guard, when phase=create and tool is `Agent|Task`: allow `subagent_type ∈ {handoff-planner, code-reviewer, ukit-small-task-maintainer, Explore, Plan, ukit-vision-analyst, claude-code-guide}`; deny others (feature-implementer, bug-debugger, general-purpose, claude) with reason pointing to `/ukit:handoff-implement`. Mirror in `.omp` bridge matcher map and `.codex/settings.json` (advisory text). Update `manifests` hook registration + `tests/manifest` parity.
- Cost: one extra node spawn only when transcript/marker says create (existing fast-path pre-filter pattern).
- Depends on T2 (phase source). Tests: HC-04, HC-06.

### T4 — P1 — Verdict kind for release gates and `test:*` scripts
- Change: `ukit/runtime/execution-ledger.mjs:788` `TEST_RUNNER_COMMAND`: add `(?:npm|pnpm|yarn|bun)(?:\s+run)?\s+(?:test(?::[\w:-]+)?|release:verify)(?:\s|$|[;&|)])`. Success-only (already: failed ⇒ `failed`). `release:verify` runs the full release gate ⇒ legitimately `test-verified`.
- Not to change: `check-only` for lint/tsc/build; pipe-masked exit status handling; currency rules.
- Tests: `tests/hooks/executionLedgerReleaseVerify.test.js` (assert `verdict.kind==='test-verified'`), `executionLedgerCli.test.js` (lint stays check-only), SH-03/SH-04/SH-07. Evidence: `evaluateCompletion` probe returns satisfied.

### T5 — P1 — Review/neutral intents in `handoff-intent.mjs`
- Change: classify `handoff-review` → `'review'`, `status|clear` → `'neutral'` in `COMMAND_TAG_SWEEP`, `NATIVE_COMMAND_HEADING`, Skill tool branches and prefilter; `commandTokenIntent` map. Guard treats only `create` as restricted; stop lane treats only `fullstack` as owner (unchanged). Review phase policy in T1: evidence = verification-evidence required only if review-fix wrote source (writeAttempted) — otherwise review evidence = verdict recorded in task file.
- Check all callers with `grep -rn transcriptHandoffIntent|classifyHandoff` and tests `c97IntentClassification`, `c97IntentScanIntegrity`, `handoffResumeIntent`.
- Tests: HR-01..03, HC-05.

### T6 — P1 — Non-gated-mode warning precision
- Change: `execution-ledger.mjs:~2927` message for `review-release`/non-gated: when `ledger.writeAttempted!==true` and no verification was attempted, downgrade to advisory `systemMessage` ("review/plan session: no verification expected") instead of the "missing verification-evidence" gate text; keep it when a write happened. Reuse the existing `no-mutation-order` valve shape.
- Also P2: `mutationOrder` residue logic — negated rules inside quoted/“Quy tắc” sections (`route-task.mjs:4140`) treat `fix/implement` as orders; add "KHÔNG|do not|never|must not" clause strip for Vietnamese+English.
- Tests: SH-01, SH-02, SH-05.

### T7 — P2 — Observability
- Stamp `phase`, `gateRelease`, `missingEvidence`, `verdict.kind` into the existing Stop row (`route-audit`/`observability-emit.mjs`) so a future "why the warning" is one grep.

### T8 — P2 — Docs
- Update `docs/HOST_CAPABILITY_MATRIX.md` (Agent matcher, marker), `handoff-create.md` (state the enforced boundary and that subagent allow-list exists), `docs/WORKLOG.md`. Skill-quality: read `.claude/skills/skill-quality/SKILL.md` before editing command/agent markdown.

## 5. Dependencies / priority
T3→T2; T1 independent; T5 feeds T1(review) and T2; T4, T6, T7, T8 independent. Order: T1, T2, T3 (P0) → T4, T5, T6 (P1) → T7, T8 (P2). Counts: **P0 = 3, P1 = 3, P2 = 2**.

## 6. Risks
- T1 releasing a Stop for create may hide a genuinely incomplete plan → mitigated by deterministic plan-artifact check.
- T3 matcher addition adds a spawn per Agent call in create sessions only (pre-filter).
- T5 enum widening: any consumer using `intent !== 'create'`⇒fullstack assumptions → grep audit listed above.
- Intent scan budget (1.2 s) shared; T1 must reuse a single scan.

## 7. Compatibility
Claude Code: hooks only. omp: bridge matcher map + customType context unchanged; add new tool names. Codex: no pre-tool hooks ⇒ T2/T3 advisory; T1/T4/T6 (Stop/ledger) apply where Stop hook exists; document gap. CLI: no new command; `ukit install` must propagate settings matcher change (existing merge strategy — verify settings merge keeps user matchers).

## 8. Verification & rollback
Per task: targeted vitest files above → `yarn test:release-core` once → `yarn release:verify` once (mirror parity + manifest). Rollback: each task is a separate commit; kill switches: `handoff.createScopeGuard=false` (exists), add `handoff.phaseGate=false` for T1/T2 (default true). Release per repo policy (git→GitHub Release→npm) is out of this plan's scope.

## 9. Acceptance
All HC/HI/HR/HF/SH cases in `HANDOFF-REGRESSION-TEST-PLAN.md` pass; a green `yarn release:verify` ends a gated session with no warning; a create session with a seeded "ready" plan stops with the planning-only message and zero source diff.
