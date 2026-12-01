---
description: "Owner-activated (this command or plain words like \"cho Sol review\"): run the current task with Sol (Codex, read-only) reviewing the plan and the final diff. Claude Code only."
argument-hint: "<goal> (empty = attach to the live task)"
disable-model-invocation: true
---
# /ukit:sol-review — main session orchestrates · Sonnet implements · Sol reviews

**Role: ORCHESTRATOR (main session, whatever model the owner chose)**
**Implementer: `feature-implementer` (Sonnet, unic-code)** · **Reviewer: Sol via `codex exec --sandbox read-only`** (alias `solReview.reviewerModel`, default `unic-sol`)

Only the owner activates the mode — with this command or in plain words ("cho Sol review …", "nhờ Sol phản biện …", "review với Sol"); both run the same preflight. Preflight already ran in the `UserPromptExpansion` hook before this text reached you: if you see this, the Codex CLI, its login, the reviewer alias, and the gateway probe all passed (the main-session model is never restricted), and the mode is bound to this task (`.ukit/storage/sol-review/<session>.json`). Other hosts (omp, Codex): this command is Claude-Code-only — say so and handle the request through the normal UKit flow.

Goal: $ARGUMENTS

## No retyping, no confirmation (owner policy)
- After activation UKit keeps the mode attached by itself: a new task id for the same goal, a compact/resume or an unbound activation is re-attached/bound automatically to the live task (same ledger, plan and findings). Only an owner STOP since the activation prevents it.
- A failed preflight is reported with its cause and retried automatically on the owner's next turn. Never tell the owner to retype `/ukit:sol-review`, copy a path or type a fixed phrase; never ask Có/Không for a Sol round.

## Goals accumulate (never dropped)
- Typing `/ukit:sol-review <goal>` again while the previous Sol task is still open (not cancelled, final not ĐẠT) starts a new Sol task that **carries every earlier goal forward**; a host `/goal <condition>` set on top of an open Sol task joins the same list. `sol-review.mjs status` shows the list.
- Plan and final review receive the list as `OWNER GOALS FOR THIS SOL TASK`; ĐỒNG Ý / ĐẠT require that **every** goal is covered — your plan must address all of them, and the task is done only when all are met (plus the host `/goal` check, which runs separately).
- A new host `/goal` replaces the previous host goal (the host keeps one); `/ukit:sol-review` goals are never replaced by it. A host goal added after the plan was approved is checked at the final review (re-plan if it changes scope).
- To drop earlier goals, cancel first (`sol-review.mjs cancel`), then start the new goal (command or plain words). A STOP during activation also discards that activation; a later STOP does not cancel the Sol task, so its goals still carry (cancel to drop them). `/goal clear` is applied only when its text reaches UKit's prompt hook (best effort).

## Protocol (in order — the Stop gate enforces 2 and 5)
1. **Plan.** Read what you need, then write the plan to `.ukit/storage/sol-review/plan-<short>.md` (scope, files, approach, tests, risks). An existing diff in the worktree is part of the input; the runner sends it automatically.
   (`<session_id>` must be this session's own id; a `--session` that differs from the host's id is refused as `session-mismatch`.)
2. **Plan review.** `node .claude/ukit/runtime/sol-review.mjs plan --session <session_id> --plan-file <file>` (run it in the background when it may take minutes; wait for the notification — never start a duplicate).
   - `ĐỒNG Ý` → proceed. Approval binds to this exact plan text; a significant replan must be re-reviewed.
   - `PHẢN BIỆN` → the output lists findings with ids (`R-xxxxxxxx`, severity, blocking). This is a **learning exchange, not a debate**: Sol shares knowledge, risks and better alternatives; you share source facts, constraints and the owner's intent. Answer EVERY open finding — adopt what improves the result (often going beyond the finding itself), adapt it when your context shows a better variant, decline with evidence what does not fit — revise the plan, review again. Never argue to win and never keep a position only to defend it; aim for a result better than the owner expects. Source edits are blocked until the current plan is approved.
   - **Counter-review (mandatory from round 2) = your decision per finding.** Write a JSON array `[{ "id": "R-…", "decision": "…", "evidence": "…", "action": "…" }]` and pass `--counter-file <file>`. Decisions: `ACCEPTED`, `PARTIALLY_ACCEPTED`, `REJECTED_WITH_EVIDENCE`, `ALREADY_RESOLVED`, `OUT_OF_SCOPE`, `OPTIONAL_IMPROVEMENT`, `NEEDS_EVIDENCE`; `REJECTED_WITH_EVIDENCE`, `ALREADY_RESOLVED` and `OUT_OF_SCOPE` need concrete evidence (>= 15 chars). Missing counter-reviews return `counter-review-required` (no round used); an unchanged plan/diff without new counter-reviews returns `no-material-change`.
   - **Rounds are bounded** (`solReview.maxRounds`, default 3: independent → resolution → targeted-final). Only critical/major blocking findings hold approval; minor/nit/suggestion never block. Outcomes: `APPROVED`, `APPROVED_WITH_NON_BLOCKING_FINDINGS`, `CHANGES_REQUESTED`, `PRIMARY_DECISION` (at the cap you have recorded a decision on every remaining blocker — adopted with a concrete change, or declined with evidence: **the final decision is yours** — proceed, and report per id Sol's view, your decision and what each side learned), `DECISION_PENDING` (cap reached but some blocker has no decision yet, or Sol just brought new evidence for it: the output lists the ids — record your decision via `--counter-file` and rerun; an unchanged candidate records `PRIMARY_DECISION` without another Sol round, a revised one gets one more learning round and then your decision stands). The cycle never ends in a tie for the owner to break. Owner answers given via AskUserQuestion are visible to Sol.
3. **Implement.** Delegate the code work to `feature-implementer` (Sonnet) with the approved plan; keep orchestration, integration and verification yourself. Preserve the owner's in-progress changes.
4. **Verify.** Run the targeted tests/checks the existing gate requires.
5. **Final review.** `node .claude/ukit/runtime/sol-review.mjs final --session <session_id>` — covers staged, unstaged and new files (sensitive files are withheld by policy).
   - `ĐẠT` for the current diff → done (together with the normal completion gate).
   - `CẦN SỬA` / `CHƯA ĐỦ BẰNG CHỨNG` → answer the findings (`--counter-file`): fix real defects (then `ALREADY_RESOLVED` + evidence), add the missing evidence, or decline with evidence; verify; review again within the round bound. In the final phase "accepted but not fixed" is not a decision — fix it or decline it. Any change to the diff after `ĐẠT` invalidates it.
6. Status/cancel: `node .claude/ukit/runtime/sol-review.mjs status|cancel --session <session_id>`.

## Advisor mode (always available — no activation, no gate)
Outside this owner-activated mode, Sol is also the primary agent's continuous cross-checker on every host with the Codex CLI (Claude Code, Codex, omp): `node .claude/ukit/runtime/sol-review.mjs advise --stage <stage> --question "<q>"`. Sol reads the user's own prompts from the mission journal, the project rules, task state, the diff and prior findings, and answers advice/minor/concern/critical items (or a one-line "on-track"). It is read-only, advisory and never approval; plan/final reviews of this mode also receive the user's prompts. Details: the "Sol advisor" section of CLAUDE.md/AGENTS.md.

## Rules
- **Decide, don't ask (owner policy).** Once the owner asked for Sol review, the main session makes every decision itself: accept or rebut findings, scope and split plans, choose approaches, order batches, proceed after `ĐỒNG Ý`/`ĐẠT`/`PRIMARY_DECISION`, and record your decision on `DECISION_PENDING`. Never ask the owner to confirm a step, pick between options you can evaluate, or approve continuing. Ask (AskUserQuestion) ONLY when every option on the table is wrong — your own position and Sol's position both fail the owner's goals or a project rule, and no third option within scope fixes it. Keep plans small enough to converge within the round bound; at the cap the decision is yours — report Sol's view, your decision and the lessons learned, not a question. This covers technical decisions inside the authorised scope only: it grants no new permissions, and owner-only confirmations (cost, infrastructure or account changes, data loss, scope expansion) still require the owner.
- A reviewer error, timeout, quota or route failure is **never** approval. Retry within the normal limits; if it persists, report it as a blocker with the verbatim reason and keep the work.
- Malformed, late or stale verdicts are rejected by the runner — do not hand-edit the state file.
- Owner STOP wins: running review jobs of this session are cancelled and late results ignored; do not restart them.
- Do not change Codex auth, provider, base URL, profile or the Codex plugin's review gate. Native `/codex:*` commands are separate and keep their own behavior.
