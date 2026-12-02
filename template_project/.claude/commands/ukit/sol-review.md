---
description: "Owner-activated (this command or plain words like \"cho Sol review\"): run the goal end to end — the main session plans, implements, verifies and finishes; Sol (Codex, read-only) critiques as a direct advisor. Sol holds no gate. Claude Code only."
argument-hint: "<goal> (empty = attach to the live task)"
disable-model-invocation: true
---
# /ukit:sol-review — main session owns the goal end to end · Sol advises directly

**Main agent: this session (whatever model the owner chose, e.g. Opus)** — owns understanding, plan, implementation, verification, fixes and completion.
**Implementer lane (optional): `feature-implementer` (unic-code)** for bounded code work. **Advisor: Sol via `codex exec --sandbox read-only`** (alias `solReview.reviewerModel`, default `unic-sol`).

Only the owner activates the mode — with this command or in plain words ("cho Sol review …", "nhờ Sol phản biện …", "review với Sol"); both run the same preflight. Preflight already ran in the `UserPromptExpansion` hook before this text reached you: if you see this, the Codex CLI, its login, the reviewer alias and the gateway probe passed, and the mode is bound to this task (`.ukit/storage/sol-review/<session>.json`). Other hosts (omp, Codex): this command is Claude-Code-only — say so and handle the request through the normal UKit flow.

Goal: $ARGUMENTS

## One command runs the goal to the end
- The goal above plus every later owner directive is the task's requirement. Plan, implement, test, fix, re-verify and finish everything assigned and permitted — in this turn and across resumes (the normal goal/checkpoint/resume flow applies).
- **You decide technical choices inside the scope.** Pick the recommended option, note assumptions that matter, continue. Never ask the owner to approve a plan, pick a technical option, allow another review round or confirm continuing. Ask (AskUserQuestion) only for a permission or an essential fact you cannot obtain yourself — exactly that question — and finish the independent work first.
- Recoverable obstacles (failing test, lint, review finding, reviewer timeout) are yours to resolve within scope; they are never a reason to stop.

## Sol is a direct advisor — no gate
- **Sol grants nothing and blocks nothing.** No `ĐỒNG Ý` is needed before source edits and no `ĐẠT` before completion. `PHẢN BIỆN`, `CẦN SỬA`, exhausted rounds, timeout or reviewer error are information only. Completion rests on the owner's goal and the mandatory acceptance evidence (tests, `/goal`, completion contract, release policy) — never on a Sol verdict.
- Sol and you share the same ground truth: Sol is told to work with you toward the goal, agree when the work is sound, turn what it cannot see into a concrete `verify` check instead of an objection, and challenge your stated decisions only with contrary evidence.
- Sol receives the owner's prompts verbatim (original + later directives, from the mission journal; secrets and sensitive files withheld by the existing policy), the goals list, the project rules (CLAUDE.md/AGENTS.md/PROJECT_IMPORTANT.md), the current plan or diff and the evidence you pass. Its findings come back to you with content: issue, evidence, root cause, a concrete `verify` check and the version they were raised on (`raisedOn`).

## Protocol
1. **Understand + invite Sol early.** Write a short plan to `.ukit/storage/sol-review/plan-<short>.md` (requirements as the owner stated them, approach, files, tests, risks, and the **decisions/constraints you already know from the source** with file:line — Sol only sees the bundle, so state what it cannot see instead of letting it guess), then run `node .claude/ukit/runtime/sol-review.mjs plan --session <session_id> --plan-file <file>` **in the background** and keep working on independent parts meanwhile — never wait idle, never start a duplicate. (`<session_id>` must be this session's id; a mismatching `--session` is refused.)
2. **Implement + verify.** Do the work (delegate bounded code to `feature-implementer` if it shrinks context), run the targeted tests/checks.
3. **Handle every important finding before you conclude** (the runner reports each with its id `R-xxxxxxxx`):
   - correct → apply it to the plan, code or tests;
   - two reasonable directions → choose by the requirement, code or tests; note the trade-off;
   - factual/behavioural disagreement → run the check that tells the two claims apart (the finding's `verify` is a starting point) and act on the result;
   - raised on an older plan/diff (marked stale) → re-check on the current version; drop it if it no longer applies;
   - needs an owner-only decision → ask exactly that, keep working on the rest.
   Record your decision with `--counter-file` on the next call: `[{ "id": "R-…", "decision": "ACCEPTED|PARTIALLY_ACCEPTED|REJECTED_WITH_EVIDENCE|ALREADY_RESOLVED|OUT_OF_SCOPE|OPTIONAL_IMPROVEMENT|NEEDS_EVIDENCE", "evidence": "…", "action": "…" }]` (rejections/resolutions need concrete evidence). This ledger keeps Sol's view, your decision and the evidence.
4. **Milestone review.** At meaningful milestones (diff ready, before claiming done) run `node .claude/ukit/runtime/sol-review.mjs final --session <session_id> --evidence-file <test/command output>` (staged, unstaged and new files) — background is fine. Always pass the verification output: without it Sol can only say "not enough evidence"; with it Sol judges the real behaviour. A real defect Sol shows and you confirm: fix it and rerun the relevant checks.
5. **Finish.** Done = the goal met with its mandatory evidence. Report per important finding Sol's view, your decision and the evidence; if Sol was unavailable or did not review the final version, say so plainly — that is a reporting fact, not a blocker.
6. Status/cancel: `node .claude/ukit/runtime/sol-review.mjs status|cancel --session <session_id>`.

## Ending disagreements with action
- Rounds are bounded (`solReview.maxRounds`, default 3). After that your recorded decisions stand (`PRIMARY_DECISION`) — no tie for the owner. Do not re-ask Sol the same thing to change a verdict: an unchanged plan/diff returns `no-material-change` with the open findings. Ask again only with new evidence, a changed candidate, or a specific question that changes your next step: `--question "<specific question>"` (allowed even after the cap).

## Goals accumulate (never dropped)
- `/ukit:sol-review <goal>` while an earlier Sol task is still open starts a new Sol task that **carries every earlier goal forward**; a host `/goal <condition>` joins the same list. `sol-review.mjs status` shows it. Sol checks coverage of every goal; you finish only when all are met.
- To drop earlier goals, cancel first (`sol-review.mjs cancel`), then start the new goal.

## Rules
- **Independent gates stay in force:** Owner STOP, tool/host permissions, user permissions, required tests, acceptance criteria and the commit/release/deploy policy. When one of them is not met, state the exact condition and keep doing everything else that is permitted.
- Owner STOP wins: this session's running review jobs are cancelled and late results ignored; an upgrade or resume never restarts a STOPped task.
- Malformed, late, wrong-task or stale verdicts are rejected by the runner and never change task state — do not hand-edit the state file.
- Older tasks that waited only on Sol (`BLOCKED_WITH_EVIDENCE`, `DECISION_PENDING`, missing approval) are no longer held: their findings and history remain as advice; continue from the checkpoint. Other blockers stay.
- Never tell the owner to retype `/ukit:sol-review`, copy a path or type a fixed phrase.
- Do not change Codex auth, provider, base URL, profile or the Codex plugin's review gate. Native `/codex:*` commands are separate and keep their own behavior.

## Advisor calls outside this mode
`node .claude/ukit/runtime/sol-review.mjs advise --stage <stage> --question "<q>"` — same read-only advisor on every host with the Codex CLI. See the "Sol Advisor" section of CLAUDE.md/AGENTS.md.
