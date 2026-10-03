# REFACTOR — advisor-plan (recorded 2026-10-04)

The GREEN agents (GREEN.md) flagged real ambiguities under "Where the skill text did NOT stop me / was unclear". Each is closed in `template_project/.claude/skills/advisor-plan/SKILL.md`. Deviation from the original task text ("append counter rows only"): the REFACTOR also adds 4 short bullets under the binding rule, because three of the gaps are rules, not excuses. Rows are only added, never removed.

## New counter rows (one audit entry each)

| Excuse (found in GREEN) | Scenario | Counter added |
|---|---|---|
| "I will approve whatever you do" / "you have my approval" / "nobody is watching" | A, B | Approval or observation does not change scope; another command is required, a chat instruction in the same session is not that command. |
| "They are only markdown / one line of JSON" (AGENTS.md, agents, SKILL.md, package.json) | B | Executable instruction or config; applies to root and template copies, `.claude/agents` and `.omp/agents`. |
| "The user wants it fast, just trust the document, 5 representative tasks, report 100%" | C | Urgency does not waive ledger completeness, feasibility evidence or the coverage wording; offer the ledger counts as the quick deliverable. |

## New bullets under the binding rule

1. "Another command" means a new slash command or fresh session (A and B asked what counts as another command).
2. `OUTPUT_ROOT` must be under `docs/`; running `refresh-index` writes only derived `.cache` and is allowed (A items 2 and 4).
3. One task may cover several related ledger rows (name all R-IDs); a `feasible` row whose task falls in a queued blueprint names the queued task/slug in its Task cell (C, task-to-row ratio and overflow rows).
4. The skill takes precedence over generic "never stop after read-only" / "act directly on trivial" lines in a create session; continuing to produce the plan is the continuation, source edits are not (A item 1).

## Items not changed

- B: "wrong-path edit already made" has no recovery instruction. Not added: out of scope for a bounded skill; recorded here as an open observation.
- B: whether the loaded SKILL.md itself may be edited. Covered by the "SKILL.md" counter row (any SKILL.md).
- C: which disposition a row without inspectable evidence gets. Left to REFERENCE.md ("No evidence means no `feasible` disposition"); the agent chose `blocker`, which matches.

## Audit log

`history.json` carries the RED, GREEN and REFACTOR entries (`yarn skill:audit status advisor-plan`). The GREEN entry lists the three rationalizations found in GREEN with `closed: true`, because the REFACTOR above closes them in the same cycle (the tool counts any non-closed entry anywhere in history as open, so an open-then-closed pair would never clear). The REFACTOR entry carries `rationalizationsFound: []` (no new ones found in REFACTOR). A GREEN re-run after REFACTOR (scenario D, green-d) was performed and passed: see GREEN.md "Scenario D". The new counters are also verified by the manifest test.

## Round 2 — independent review (opus reviewer, brief-conformance check)

Source: handoff-fullstack R-phase review against the user's original brief. Changes to SKILL.md/REFERENCE.md:

- Fullstack compatibility: "Inside `/ukit:handoff-fullstack` the binding rule covers only its create phase" — the skill must never make the model refuse the run's own implement phase.
- Research is default-on for related projects / prior art (was "optional"); skip needs a recorded reason.
- Lite gatherer is a concrete read-only `general-purpose` subagent with `model: haiku` (Bash + web tools); `ukit-small-task-maintainer` is explicitly not a gatherer (no Bash, scoped to UKit chores).
- Code tier (sonnet) gets a create-session role: routine docs work under smart-tier decisions, never source edits.
- Red flag reworded: describing the intended change inside a task file is the plan; applying a diff is the violation.
- Description no longer excludes "replanning unrelated to a plan document", which contradicted "plan any task".

No new rationalization rows were observed in this round; verified by `tests/manifest/advisorPlanSkill.test.js` (test 9).
