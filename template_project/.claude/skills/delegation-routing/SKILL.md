---
name: delegation-routing
description: Use when the main session (especially Opus / Tier 3) must decide whether to do work inline or hand it to a worker, which model tier each piece of work gets (Haiku / Sonnet / Opus), how to split a goal into parallel worker briefs, or how to review and sign off worker output. Also when unsure which tier a task needs.
---

# Delegation & Model Routing

The main session is the **brain**: it understands the goal, splits it, assigns each piece to the cheapest tier that can do it **correctly**, runs independent pieces in parallel, reviews every result, and owns what is reported to the user. Quality first, then speed, then tokens.

UKit's runtime already binds a tier to inheriting dispatches on Claude Code (see "Engines"). This skill is the judgment around it — it never overrides a runtime risk/escalation decision downward.

## 1. Tier table

| Work | Tier | Examples |
|---|---|---|
| Light, mechanical, determinate output, no judgment | **lite** (Haiku) | find/list/search/summarize/read logs and report; run lint/test/build and report; typo, label text, set version, add changelog/worklog entry; plain git add/commit/push/pull/sync |
| Routine implementation, everyday standard work | **code** (Sonnet) | implement a feature from a clear brief; fix a located bug + regression test; refactor with unchanged behavior; write tests; make a failing test pass; docs that need understanding |
| Deep thinking, high focus, high stakes | **smart** (Opus) | root cause of a non-obvious/intermittent failure; race/deadlock/leak/perf; data integrity; architecture/design/trade-offs/planning; security; migration design; cross-module defects; ambiguous requirements; code review verdict; final sign-off |

## 2. Asymmetry rules (owner-mandated, non-negotiable)

- lite → code when unsure: **acceptable**. code → lite: **never**. A brief with any diagnosis, decision, behavior change, or an implement step anywhere (any clause, any line) is not lite.
- code → smart when unsure: **acceptable**. smart → code when unsure: **never**. If you cannot say confidently "this is routine", keep it on Opus.
- Repeated failure of a worker (same target, 2 attempts) → one tier up, never retry the same brief a third time.
- Still undecided how to approach it? Ask the Sol advisor (`node .claude/ukit/runtime/sol-review.mjs advise --stage planning --question "…"`, where the Codex CLI exists) before committing to a split.

## 3. Inline or delegate (speed rule)

Delegate only when it makes the result **faster or better**:
- **Delegate**: self-contained work with noisy output (tests, logs, broad search), independent pieces that can run **in parallel**, routine implementation an Opus main would otherwise do itself.
- **Keep inline**: a trivial mechanical edit, a single-call answer, work needing tight back-and-forth or shared context across steps, your own small fix after review — when a hand-off costs more time than the work.
- Don't chop one coherent change into sequential worker steps; don't run dependent pieces in parallel.
- Scale workers to the task: 1 for a focused job, 2-4 for independent areas, more only for genuinely wide work.
- Code Mode, only when the `ukit-codemode` `run` tool is listed: a lane (analysis, implementation, testing, review, Sol Review) with 3+ read-only lookups whose raw output it does not need may use one `run` program. It changes no routing, ownership, priority or tier; see `references/code-mode.md`.

## 4. Splitting and briefing

1. Split into pieces with **no overlap** and explicit dependencies; independent pieces go out together — several worker dispatches in **one message**.
2. Each worker gets **one complete brief** (workers do not see your context): goal, scope and boundaries (what not to touch), relevant findings/file paths, acceptance criteria, the verification to run, expected output format, stop condition.
3. Don't name a `model` when the runtime binds the lane (Claude Code inheriting dispatch); name an agent whose definition pins the tier when you need a specific one (`feature-implementer`/`bug-debugger` = code, `code-reviewer`/`ukit-deep-reasoner` = smart).

## 5. Review and sign-off (accountability)

You own every worker's result. Before reporting, check each against the **original request** with fitting evidence:
- Code change → read the diff; tests/verification actually ran and passed (exit status), scope respected.
- Read/report → sources cited, command output/exit status shown, what is unverified stated.
- Git/ops → the target state (remote ref, tag, published version) actually observed.
- Missing evidence, partial work or "done" without proof → fix it yourself if small, otherwise re-dispatch with a sharper brief or one tier up. Never forward a worker's claim unverified.

For substantial delegated work, record the review in the task's existing handoff or mission evidence: scope or exact revision reviewed, reviewer and host-observed model (or **unknown**), checks and their outcomes, and any open findings. A new revision needs review of the changed work before sign-off. A worker's summary, a requested model, or a passing test alone does not prove Opus reviewed the result. On Claude Code, UKit writes an advisory `kind: "review"` row to `.ukit/storage/cache/dispatch-records.jsonl` when a worker's final message contains a single `Final verdict:` or `VERDICT:` line. It holds the reviewer's host-observed model, the models seen in the recent part of the main session's transcript, whether the reviewer differs from all of them (older turns are not checked), the verdict, and the reviewed commit or candidate if stated; cite that row as the review evidence. With no row (other engines, or no verdict line), record the review manually as above. The row is evidence, not a gate. Keep the task open when its required review is missing; this guidance does not replace the host's completion gate or the release's independent review receipt.

## 6. Engines

- **Claude Code**: a `general-purpose` (or untyped) dispatch without `model` gets the lane tier bound by UKit (`orchestration.bindInheritingDispatch`, default on); explicit `model` and agents with a pinned `model:` are left alone.
- **omp**: use the role agents (`@smol` lite, `@default` code, `@slow` smart) — no UKit model bind.
- **Codex**: no subagent model binding — the main session does the work; still apply §2 to decide what needs extra care or Sol's advice.

## 7. Red flags

- "It's just a one-liner" on logic, auth, config semantics or data → not lite.
- "I'll do it myself, it's faster" on multi-file routine work under an Opus main → delegate it (parallel where possible).
- Forwarding a worker's summary as the answer without checking evidence.
- Sequential chains of tiny workers that one brief could cover.

Sources and the evidence behind these rules: `references/sources.md`.
