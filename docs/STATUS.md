# STATUS

## Active work
Improving UKit handoff pipeline (speed + quality). Maintainer-mode edits to `.claude/commands/ukit/`, `.claude/agents/`, `docs/AI_HANDOFF/RULES.md`, `.ukit/storage/config.json` — always kept in sync with their `templates/` counterparts.

## Done (all verified in-sync + JSON-valid)
1. `handoff.maxParallelAgents`: 3 → 12 (`.ukit/storage/config.json` + template). Comments updated: risk ceiling ~10-15, avoid 20+ (context-window blowup on report injection back to orchestrator). The number now lives **only** in `config.json` — see item 11.
2. Phase 4 Review parallelized (was sequential) — `handoff-review.md` + `handoff-fullstack.md` (R2), batched by `maxParallelAgents` same as Phase 3 Implement.
3. Doc mentions of the wave-width default synced across `handoff-implement.md` / `handoff-fullstack.md` (superseded by item 11 — the number was later removed from docs entirely).
4. Quality: `handoff.plan.minTestsEdgeCase` 1 → 2, must be **different kinds**. Wired into: `config.json`, `handoff-planner.md`, `code-reviewer.md`, `RULES.md`, `handoff-create.md`, `handoff-fullstack.md` (+ all templates).
5. Quality: new `handoff.plan.requireLintOrTypecheckInVerification: true`. Reviewer checks this as review-order step 0 → `CHANGES-REQUESTED` if missing.
6. **P2.5 — independent plan review gate.** New step between plan-write and commit in `handoff-create.md` (Step 2.5) and `handoff-fullstack.md` (P2.5): calls `code-reviewer` (`REVIEW_TARGET_TYPE=plan`) as a separate agent invocation on `PLAN.md`. `Issues Found` → planner revises + resubmits; `Approved` → proceed. One-line pointer added in `handoff-planner.md`.
7. **P2.5 loop cap.** `code-reviewer.md` Spec/Plan Review now appends each verdict to PLAN.md's `## Plan Review Log` as a numbered `### Round <N>` entry (not overwritten). Step 2.5 / P2.5 count existing rounds before invoking the reviewer again; at ≥3 prior `Issues Found` rounds, STOP and escalate to human instead of looping a 4th time.
8. **Same-wave file-conflict precheck.** `handoff-implement.md` (Step 2) and `handoff-fullstack.md` (I2) now require an explicit check — before spawning any wave, compare `Target Files` across all tasks in that wave; any overlap → STOP, mark both tasks `needs_breakdown`, report to human. Code-level safety net for the planner's own §2 Scope constraint.
9. **TDD RED-state verification.** Executor Report template (`handoff-implement.md` 3b, `handoff-fullstack.md` I3/3b) now requires a `RED_OUTPUT` field with the actual failing-test output pasted, not a bare claim. `code-reviewer.md` step 1 (Test Plan adherence) checks this field is present and non-vague → `CHANGES-REQUESTED` if missing/fake. `RULES.md` Phase 3 description updated to match.
10. Loose end closed: `templates/.claude/commands/ukit/handoff-create.md` "≥1 edge case" wording synced.

11. **Killed the config-vs-docs drift class.** `maxParallelAgents` had been bumped to 12 in `config.json` while 8 doc lines still said `default **10**` — the same drift as item 3, recurring because the value was hand-copied into prose. Removed the hardcoded number from all 8 lines (`handoff-implement.md`, `handoff-fullstack.md` ×3, `handoff-review.md`, `handoff-planner.md` + templates); every line already said "read from `.ukit/storage/config.json`", so the value now has exactly one home. Archive under `docs/AI_HANDOFF/archive/` deliberately left untouched (historical record).

12. **The drift guard now runs.** `vitest.config.js` excludes `tests/handoff/**`, so the handoff policy tests collect 0 files under `yarn test` — anything placed there is a hand-run script. New `tests/consistency/configDocsSync.test.js` sits where vitest actually collects it and locks three invariants: template↔active byte-parity for `.md` files without `{{ }}` variables, `handoff` config parity between both `config.json` copies (by value — key order differs and is not meaningful), and no doc restating a numeric `handoff.*` default that contradicts config. Verified RED by re-injecting both bugs before accepting green.

    **Known limit, by design**: `.claude/` is a gitignored dev mirror (only `handoff-fullstack.md` is tracked), so on a fresh clone the byte-parity check finds no active copy and skips rather than false-failing. It is fully effective where the drift is actually introduced — the maintainer's working tree, on `yarn test`. The hardcoded-default scan has no such limit: it also scans `templates/.claude/`, which is tracked, so it holds in CI too.

All 12 items verified: active/template pairs byte-identical (now enforced by test, not by hand), `config.json` JSON-valid, full suite **948/948 across 62 files**.

## Next
No agreed-but-unimplemented items right now. All items the user asked for across this thread are shipped and template-synced.

Deliberately **not** done, with reasons — do not "fix" these without re-reading:
- **`handoff-fullstack.md` duplicates 57% (248/434 non-blank lines) of the three standalone commands.** Left as-is on purpose. A slash command loads only the file invoked, so the duplication costs zero runtime tokens; deduplicating would fragment the user's primary one-shot path for no measurable gain. The divergence risk it creates is covered by the item-12 guard instead.
- **`tests/handoff/**` stays excluded from vitest.** Not re-enabled here — those are hand-run cycle scripts. Any invariant that must hold continuously belongs in `tests/consistency/`.

## Autonomy preferences (user-confirmed 2026-08-19)
- `handoff-fullstack` — one-shot, the default path. Keeps its **conditional P0 question window**: asks only when the prompt is ambiguous about *what gets built*, batched into one `AskUserQuestion`, then silent until the Final Report.
- `handoff-implement` — one-shot, never asks.
- `handoff-create`, `handoff-review` — may ask.
Current files already satisfy all four; no edits were needed.

## Notes
- **Persist-before-compact discipline:** whenever a context-cap hook fires mid-task, write remaining/in-flight work into this file's Active work / Next section *before* doing anything else, so `/compact` or a fresh session can resume without re-deriving state. Read this file first at the start of any continuation.
- User's explicit priority for this whole thread: quality first; speed compensated via parallel agents (`maxParallelAgents=10`, deliberately not 20 — pipeline's own docs warn 20+ risks blowing out the orchestrator's context window), never by cutting quality/testing rigor.
- Active/template file pairs must stay byte-identical after edits (verify via `diff` after each change).
