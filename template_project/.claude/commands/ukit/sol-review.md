---
description: "Owner-only: run the current task with Sol (Codex, read-only) reviewing the plan and the final diff. Claude Code only."
argument-hint: "<goal> (empty = attach to the live task)"
disable-model-invocation: true
---
# /ukit:sol-review — Opus orchestrates · Sonnet implements · Sol reviews

**Role: ORCHESTRATOR (main session, Opus 5.5)**
**Implementer: `feature-implementer` (Sonnet, unic-code)** · **Reviewer: Sol via `codex exec --sandbox read-only`** (alias `solReview.reviewerModel`, default `unic-sol`)

Only the owner typing this command activates the mode. Preflight already ran in the `UserPromptExpansion` hook before this text reached you: if you see this, the Codex CLI, its login, the reviewer alias, the gateway probe and the main model all passed, and the mode is bound to this task (`.ukit/storage/sol-review/<session>.json`). Other hosts (omp, Codex): this command is Claude-Code-only — say so and handle the request through the normal UKit flow.

Goal: $ARGUMENTS

## Protocol (in order — the Stop gate enforces 2 and 5)
1. **Plan.** Read what you need, then write the plan to `.ukit/storage/sol-review/plan-<short>.md` (scope, files, approach, tests, risks). An existing diff in the worktree is part of the input; the runner sends it automatically.
2. **Plan review.** `node .claude/ukit/runtime/sol-review.mjs plan --session <session_id> --plan-file <file>` (run it in the background when it may take minutes; wait for the notification — never start a duplicate).
   - `ĐỒNG Ý` → proceed. Approval binds to this exact plan text; a significant replan must be re-reviewed.
   - `PHẢN BIỆN` → address the grounds, revise the plan, review again. Source edits are blocked until the current plan is approved.
3. **Implement.** Delegate the code work to `feature-implementer` (Sonnet) with the approved plan; keep orchestration, integration and verification yourself. Preserve the owner's in-progress changes.
4. **Verify.** Run the targeted tests/checks the existing gate requires.
5. **Final review.** `node .claude/ukit/runtime/sol-review.mjs final --session <session_id>` — covers staged, unstaged and new files (sensitive files are withheld by policy).
   - `ĐẠT` for the current diff → done (together with the normal completion gate).
   - `CẦN SỬA` / `CHƯA ĐỦ BẰNG CHỨNG` → fix or add evidence, verify, review again. Any change to the diff after `ĐẠT` invalidates it.
6. Status/cancel: `node .claude/ukit/runtime/sol-review.mjs status|cancel --session <session_id>`.

## Advisor mode (always available — no activation, no gate)
Outside this owner-activated mode, Sol is also the primary agent's continuous cross-checker on every host with the Codex CLI (Claude Code, Codex, omp): `node .claude/ukit/runtime/sol-review.mjs advise --stage <stage> --question "<q>"`. Sol reads the user's own prompts from the mission journal, the project rules, task state, the diff and prior findings, and answers advice/minor/concern/critical items (or a one-line "on-track"). It is read-only, advisory and never approval; plan/final reviews of this mode also receive the user's prompts. Details: the "Sol advisor" section of CLAUDE.md/AGENTS.md.

## Rules
- A reviewer error, timeout, quota or route failure is **never** approval. Retry within the normal limits; if it persists, report it as a blocker with the verbatim reason and keep the work.
- Malformed, late or stale verdicts are rejected by the runner — do not hand-edit the state file.
- Owner STOP wins: running review jobs of this session are cancelled and late results ignored; do not restart them.
- Do not change Codex auth, provider, base URL, profile or the Codex plugin's review gate. Native `/codex:*` commands are separate and keep their own behavior.
