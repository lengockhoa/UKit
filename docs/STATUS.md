# STATUS

## Active work
Improving UKit handoff pipeline (speed + quality). Maintainer-mode edits to `.claude/commands/ukit/`, `.claude/agents/`, `docs/AI_HANDOFF/RULES.md`, `.ukit/storage/config.json` — always kept in sync with their `templates/` counterparts.

## Done (all verified in-sync + JSON-valid)
1. `handoff.maxParallelAgents`: 3 → 10 (`.ukit/storage/config.json` + template). Comments updated: risk ceiling ~10-15, avoid 20+ (context-window blowup on report injection back to orchestrator).
2. Phase 4 Review parallelized (was sequential) — `handoff-review.md` + `handoff-fullstack.md` (R2), batched by `maxParallelAgents` same as Phase 3 Implement.
3. All doc mentions of `default **3**` → `default **10**` across `handoff-implement.md` / `handoff-fullstack.md`.
4. Quality: `handoff.plan.minTestsEdgeCase` 1 → 2, must be **different kinds**. Wired into: `config.json`, `handoff-planner.md`, `code-reviewer.md`, `RULES.md`, `handoff-create.md`, `handoff-fullstack.md` (+ all templates).
5. Quality: new `handoff.plan.requireLintOrTypecheckInVerification: true`. Reviewer checks this as review-order step 0 → `CHANGES-REQUESTED` if missing.
6. **P2.5 — independent plan review gate.** New step between plan-write and commit in `handoff-create.md` (Step 2.5) and `handoff-fullstack.md` (P2.5): calls `code-reviewer` (`REVIEW_TARGET_TYPE=plan`) as a separate agent invocation on `PLAN.md`. `Issues Found` → planner revises + resubmits; `Approved` → proceed. One-line pointer added in `handoff-planner.md`.
7. **P2.5 loop cap.** `code-reviewer.md` Spec/Plan Review now appends each verdict to PLAN.md's `## Plan Review Log` as a numbered `### Round <N>` entry (not overwritten). Step 2.5 / P2.5 count existing rounds before invoking the reviewer again; at ≥3 prior `Issues Found` rounds, STOP and escalate to human instead of looping a 4th time.
8. **Same-wave file-conflict precheck.** `handoff-implement.md` (Step 2) and `handoff-fullstack.md` (I2) now require an explicit check — before spawning any wave, compare `Target Files` across all tasks in that wave; any overlap → STOP, mark both tasks `needs_breakdown`, report to human. Code-level safety net for the planner's own §2 Scope constraint.
9. **TDD RED-state verification.** Executor Report template (`handoff-implement.md` 3b, `handoff-fullstack.md` I3/3b) now requires a `RED_OUTPUT` field with the actual failing-test output pasted, not a bare claim. `code-reviewer.md` step 1 (Test Plan adherence) checks this field is present and non-vague → `CHANGES-REQUESTED` if missing/fake. `RULES.md` Phase 3 description updated to match.
10. Loose end closed: `templates/.claude/commands/ukit/handoff-create.md` "≥1 edge case" wording synced.

All 10 items verified: active/template pairs byte-identical via `diff`, `config.json` JSON-valid.

## Next
No agreed-but-unimplemented items right now. All items the user asked for across this thread are shipped and template-synced.

## Notes
- **Persist-before-compact discipline:** whenever a context-cap hook fires mid-task, write remaining/in-flight work into this file's Active work / Next section *before* doing anything else, so `/compact` or a fresh session can resume without re-deriving state. Read this file first at the start of any continuation.
- User's explicit priority for this whole thread: quality first; speed compensated via parallel agents (`maxParallelAgents=10`, deliberately not 20 — pipeline's own docs warn 20+ risks blowing out the orchestrator's context window), never by cutting quality/testing rigor.
- Active/template file pairs must stay byte-identical after edits (verify via `diff` after each change).
