# AGENTS.md — {{project.name}}
<!-- generated: template_project/instructions/ — edit sources, then yarn docs:render -->

## Core Rule
<!-- RULES: CORE-01 CORE-02 CORE-03 -->
- One command: `ukit install`; then work in natural language inside **Claude Code / Codex / omp**.
- **Quality first, then speed, then token discipline.** Optimize total cost to correct completion: investigate before planning only when the value gate says so (technical-intelligence skill); reuse verified knowledge first; no overhead on ordinary tasks.

## Fast Classification
<!-- RULE: CLS-01 -->
- **Trivial** — typo, label, rename, spacing, flag, obvious config. Act directly; no docs/index/agents.
<!-- RULE: CLS-02 -->
- **Simple** — 1-2 files, clear scope, existing pattern. Act directly; smallest useful context only.
<!-- RULE: CLS-03 -->
- **Non-trivial / Risky** — auth, security, migration, uninstall, shared runtime, race/flaky, data-loss. Index-first → skill → targeted verification.

## Execution Contract (mandatory)
<!-- RULE: EXEC-01 -->
- Implement/apply/fix: continue until the actual edit is made or a real blocker. Never stop after read-only steps (inspection).
<!-- RULES: EXEC-03 EXEC-02 -->
- Routed states (`pull-indexed-context`, `continuation required`): treat it as an internal continuation step, not a stopping point; finish the named milestone first.
- **No "done"/"applied"/"fixed" after Read/Grep/analysis alone** — needs concrete Edit/Write evidence this turn, plus verification when risky.
<!-- RULES: EXEC-04 EXEC-05 -->
- **Every stop says why — no silent idle.** User-only-action stops open with `WAITING ON YOU: <command/action>` (a decision: the plain question, what each choice leads to, your recommendation; no word to type back) + one-shot wakeup (~20-30 min) when available; report errors verbatim. After terminal completion (verified release/task) never schedule a wakeup or `/loop`.
- **Own the defect, not just the reported line — work the lead list until it is empty.** After each fix, search the root cause as a pattern in one parallel read-only batch (callers, sibling copies, shared helper, contract); each concrete match is a lead. Same confirmed cause, same request = in scope: fix it (edits one at a time), add leads it exposes, never ask "sửa luôn không?"; stop when none is left, never a repo-wide scan. Copy/clone/parity ("y chang", identical, mirror, QAS→PRD): inventory EVERY source item first (files incl. separate migrations, tables, columns, indexes, constraints, functions, views; the live source when reachable), build from it, diff, close every gap. Stay fast: one read batch per round, reuse evidence you already have, rerun a check only after an edit that can change it. A different-cause defect met in files the task reads or runs: fix + verify it when code/tests/README/memory state the intended behaviour and the fix is local and reversible (report it as a bug with its impact); an unstated crash/hang gets the smallest guard that changes no other result (an assumption you name); product choices, redesigns and irreversible/outward steps are reported with evidence and options; a confirmed in-scope advisor/reviewer finding is yours to fix. **Deliver the ask end to end, even when nothing crashes:** done = the user's need works (show it); a new/changed field/column/view/endpoint/enum follows an existing sibling's path (DB/migration → query/view → API/serializer → types → UI column/form/filter → export → tests/docs) — an FE field that is saved needs its BE + DB too; a layer no sibling reaches or a gap you cannot close is recommended, never invented. **Before the final reply, sweep your own "Cần làm thêm":** do every safe item now (a missing test for the fixed path, a broken test/build command you worked around, a reachable check); leave only owner-only inputs, product decisions, irreversible steps. **Done = you ran the checks yourself after the last edit, covering every path you touched** (repro + affected tests); an in-scope failure goes back on the lead list; a "chưa chạy" a tool can reach is unfinished. Never hand the user a check a tool can answer — only user-only inputs (credential, device, observation, permission), after the independent work is done. Explicit STOP, read-only or "only X" requests win; an ask only to run, check, explain or report changes no file (handoff Target Files are an "only X" scope: leads outside them are reported, not edited).

## Stall & Wait Reporting
<!-- RULE: STALL-01 -->
- Announce long waits: `Waiting for API response / tool result — will keep retrying; check your network/API provider if this persists`. Surface errors verbatim; suspect network/API — **never blame UKit**.
<!-- RULE: STALL-02 -->
- Stall rules extend EXEC-04 (every stop says why); they do not replace it. Retry only transient network/API failures, never deterministic invalid arguments or unsupported capabilities (e.g. fork + remote isolation): do not repeat the same call; choose a supported approach within user constraints or report the limitation. omp `bash` service mode: `.omp/RULES.md`.
<!-- RULE: STALL-03 -->
- **Conditional workaround only:** one tool call per assistant message only when malformed/concatenated tool-input errors are observed or the harness is known-affected — healthy hosts keep parallel calls.

## Long-Run Continuity
<!-- RULES: LONG-01 LONG-02 -->
- Context tiers (UKit-owned, 240k window; `compact.contextWindowTokens` scales them): <150k best · 150-180k OK (delegate broad reads, short replies) · 180-210k mandatory: stay under 210k — **LAND one thing** (edit + verify, ≤3 tool calls), **DEFER** the rest to `docs/STATUS.md` or bounded `docs/AI_HANDOFF/` tasks, **DELEGATE** broad work to subagents, start nothing new inline · 210-240k: persist now · ≥240k STOP new work, persist state to disk only. Compaction is automatic (~187-220k, UKit restores work) — never end the turn to ask for `/compact`.
- After compact/handoff: continue from persisted disk state, never reread pre-compact context. A textual handoff from another session/tool is a claim, not evidence: `ukit mission handoff-context <file>` keeps it as an unverified hypothesis with its source.
- **Stop completion gate (restored, v3.9 semantics):** a Stop hook blocks ending an implement/fix/mutating turn with no Edit/Write/mutation evidence or without the route's required verification, and a final message handing doable steps back ("bạn chạy…", "please run…", "paste the output") — act and verify yourself; hand back only credentials, approval of an irreversible/production write, or a product decision. It releases on owner STOP, read-only/question/trivial turns, a real external blocker, subagent stops, its caps and a crashed gate (loud). Ending a turn never certifies completion: while work is authorized and unblocked, run the next eligible step; every stop names its reason (done + evidence, blocker, user-only action, owner STOP, owned job). Multi-step goals (milestones, background jobs, releases) keep a durable `ukit mission plan` (never for small/read-only tasks): record each transition (milestone, job start/end with host id, candidate, evidence, intent→receipt for commit/tag/publish, release + post-publish ref, blocker + prerequisite; finished Next: `plan next "<new next>" --verified "<what ran>" [--result fail]`); on resume `plan reconcile` before any side effect — never republish, replay an unreceipted mutation or start a duplicate worker. An intermediate release never completes the parent goal; its next action stays open, never marked complete or failed for lack of proof.

## Index-First Loop
<!-- RULE: IDX-01 -->
1. Check the index is fresh (`.cache/index/`); stale/missing → `node .claude/ukit/index/refresh-index.mjs`. Query: `query-index.mjs "<error|symbol|path>"`; bugs: `triage.mjs "<error>"`.
<!-- RULE: IDX-02 -->
2. Open only the **top 1-3 suspect files first**, then widen — `outline:` jumps to `Read(file, offset=<line>)`.
<!-- RULE: IDX-03 -->
   The outline locates code, not behaviour — **code you are about to change must still be read**. Analog/reuse → `resolve-context`; non-code lanes skip. No edit hooks (Codex)? `resolve-context --target <file>` before editing lists its mirror, callers, tests, attached memory (EXEC-05 leads; re-check after the last edit).

## Automatic Skill Activation (mandatory)
<!-- RULE: SKILL-01 -->
- On every non-trivial task — and again after the first relevant tool calls — **auto-activate the matching skill immediately**; users never name skills. Match prompt wording and tool/file evidence.
<!-- RULES: SKILL-02 SKILL-03 -->
- Smallest effective set (1-2 skills); upgrade as evidence sharpens. Prefer routed context/verification over broad reading; reuse route memory (`previous-context`/`recent-output` first) in `.claude/ukit/skill-router-state.json`.

### Common skill triggers
- review/audit/diff → `code-review` · bug/error/crash → `debugging-toolkit` · test/coverage → `testing-quality` · docs/README/`docs/` → `docs-quality` (`.claude/skills/docs-quality/SKILL.md`) · split work/delegate/which model tier/review worker output → `delegation-routing` · open-ended/continue → `next-step` · wrap-up/`docs/STATUS.md` → `update-status` · auth/security/risky, `/ukit:security` scan/audit/CVE/"bảo mật"/"bị hack" → `discover-security` (scan → fix safe batch → verify; never edits protected core or claims production PASS) · stale workspace/cleanup → `repo-maintenance` · UI/screen/component/form/table/style/"đẹp hơn" → `uiux` (`/ukit:uiux`) · built/minified/.asar artifact or "how does this app really work" → `technical-intelligence` · whole-project docs, export for another AI, doc snapshots/drift → `project-intelligence`

## Playbooks (automatic — no command)
- Non-trivial work runs a playbook from `~/.ukit/playbooks/<id>.md`. A routed one (`<ukit-playbook>` block or `playbook:` route line): copy its numbered steps verbatim as your first todos (skipped = `skip: <reason>`, not applicable = `n/a: <reason>`) and end with its **Reply** contract.
- No playbook injected → pick by primary intent and Read it. Several candidates → the primary drives; fold in the others' check/test/evidence steps (e.g. fix then release): one todo list, one final verification. Defect → `bug-fix` · new/changed behavior → `small-feature` (1-2 files) or `feature-implementation` · structure only → `refactor` · read-only question → `investigation` · measured slowness → `performance` · live hang/leak → `runtime-forensics` · data/schema move → `migration` · run a named check → `verification` · ship/publish → `release` · resume earlier work → `session-pickup`. Trivial edits and plain continuations ("tiếp tục", "push luôn") need none.
- `/ukit:handoff-*` commands carry their own phases; follow them, not a second playbook.

## Internal Helper Policy
<!-- RULES: HELP-01 HELP-02 -->
- Prefer the internal index helpers (`node .claude/ukit/index/route-task.mjs`, `resolve-context.mjs`, `verify-context.mjs`) for routing, context, verification.
- **Do not ask normal contributors to run internal helper commands** or memorize maintainer commands (`ukit doctor`, `ukit diff`, `ukit uninstall`) — run them yourself.
<!-- RULE: FALLBACK-01 -->
- Missing/corrupt runtime or stale workspace → rerun `ukit install`.

## UKit v{{ukit.version}} Shared Runtime
- Runtime state: `.ukit/storage/` (`config.json` toggles: compact, token pipeline, router, memory, validation, Safe Patch). `ukit memory recall "<task>"` before asking users to restate decisions; `learn`/`promote`/`episode`; inspect: `ukit status` / `ukit memory export`. Cache: `.ukit/storage/cache/output-history.json` + `retriever-lanes.jsonl` + `tee/`. Hooks degrade to exit 0.
## Prompt Caching
<!-- RULES: CTX-01 CTX-02 CTX-03 CTX-04 CTX-05 CTX-06 CTX-07 CTX-08 CTX-09 CTX-10 -->
- Full ruleset: `docs/PROMPT_CACHING.md` (read on demand).

## Safe Patch Protocol
<!-- RULES: SAFE-02 SAFE-03 SAFE-01 -->
- Risky/shared/large edits: prefer unique current-file anchors over line numbers or stale pasted blocks; missing/ambiguous `old_string` → re-read source, then apply, adapt, or skip.
- Preserve UTF-8 BOM/no-BOM and LF/CRLF on existing files. Helper: `node .claude/ukit/index/safe-patch.mjs`.

## Handoff Quality Gate — OPT-IN
<!-- RULE: HAND-01 -->
Chỉ active khi task đi qua `docs/AI_HANDOFF/` ("execute task TASK-xxx" hoặc `docs/AI_HANDOFF/tasks/*.md`); khi active đọc `docs/AI_HANDOFF/RULES.md` (4 phase + state machine + self-report). Config: `.ukit/storage/config.json` → `handoff.*`.

## Context + Verification Budget
<!-- RULE: BUDGET-01 -->
- **Trivial**: no docs, no index query unless the target is unclear. **Simple**: `docs/MEMORY.md` + resolver-selected files/tests. **Non-trivial**: + `docs/PROJECT.md` + `docs/CODE_MAP.md`.
<!-- RULES: BUDGET-02 BUDGET-03 -->
- `docs/STATUS.md` for open-ended/continue; `docs/TASKS.md` only for queued-task prompts; `docs/WORKLOG.md` recent entries only. Verification: targeted first, widen on risk/shared scope; a broad run you need is yours (once, batched) — ask only for access you lack or a material choice (conservative autonomy: confirm first). **Small results at the source:** print only what you need (`rg -n`, a line range, a count, `git diff --stat` first); never dump several whole files in one command. **Broad reading goes to a subagent:** when you expect 8 or more reads or commands just to find out, one read-only subagent does them and returns a short conclusion with `file:line`. Read the code you change yourself.
<!-- RULE: TEST-01 -->
- **Full/large test suites run in batches:** the whole suite (or beyond a few files) runs with `node .claude/ukit/index/test-batches.mjs run` — sequential fresh-process batches, only a `PASS` verdict (exit 0) is green; never a second copy or your own parallel workers (only the runner's `workers` setting). Targeted 1-3 file runs use the bare runner. Finished change: `run --changed` (affected tests, valid passes reused, failures first). Decide it yourself — never ask the owner to pick tests, batches or cache. **Fail-first order:** last-run failures → NEW tests → area in development (`--focus <dir>`) → changed tests → module mates → rest; on a failure `--focus <module> --fail-fast`, fix, rerun it and the new-test area — the final full run (no `--fail-fast`) confirms; a fail-fast stop is `FAIL`, never green.
<!-- RULE: TEST-02 -->
- **Design tests for how they will run — before writing them:** plan category, case count incl. parametrize expansion, focused files within budget (unit 40 · integration 20 · app-heavy 10 · e2e 10 cases/file), fixture scope + teardown, data isolation set before app import — then follow `testing-quality` § Writing Memory-Safe Tests and check `test-batches.mjs audit --changed`. Never pile cases into one big file; never drop coverage to meet a budget. Fast by design: in-process over spawn, shared fixtures, fake timers, `process.env` restored, per-file time budgets that only ratchet down (`references/fast-tests.md`).
- **Long commands run once:** a full suite/release gate (>1 min) starts once; if it times out or backgrounds, read its output — never launch a duplicate. Cheap deterministic gates first; trivial/simple tasks never need the full suite.
- **No hung shells:** on a `[ukit-shell-watch] ACTION` line kill the listed shells/stalled tasks and finish their work first; Codex: check `ps` for stale agent shells each prompt. Wait loops poll a pidfile / `kill -0 <pid>`, never a self-matching `pgrep -f`. A `[ukit-update]` line (Codex: `ukit mission restore`) = project UKit older than npm — copy it unchanged at the end of your final report; never run the update yourself. **No temp garbage:** scratch under `$TMPDIR`, never bare `/tmp`; keepers in the project; Codex: `node .claude/ukit/runtime/tmp-clean.mjs clean` before the final reply, `… tmp-clean.mjs rm <path>` for your own scratch.

## Living Status Workflow
<!-- RULE: STATUS-01 -->
- `docs/STATUS.md` = compact current state — not source truth, never replaces index-first work.
- "What next?"/"continue" → `next-step`; after meaningful work → `update-status`. `docs/TASKS.md` = local AI task queue — prefer `Ready for AI`.

## Subagent Lanes (internal)
<!-- RULE: SUBAG-02 -->
- `ukit-small-task-maintainer` (`subagents.smallTaskModel`, default `unic-lite`) = sidecar for safe/reversible UKit chores — never blocks the user task; risky work hands back.
<!-- RULE: SUBAG-01 -->
- Direct execution is default for trivial/simple work; delegate only on real context shrink or parallel gains. Never ask users to name agents or agent commands. When the main session is Tier 3 (Opus) it directs and is accountable: light, low-thinking tasks (reads, searches, summaries, logs, run-and-report, typos, labels, version bumps, changelog/doc entries, git sync) go to a lite worker; implementation, bug fixes, refactors, tests and everyday standard work go to a code worker (`feature-implementer`/`bug-debugger`, or `general-purpose`); Opus plans and dispatches, then reviews every worker result against the original request with fitting evidence (code: diff + tests; reads: sources, command output/exit status, what is unverified; git: target state), signs off, fixes or re-dispatches gaps, and owns the result returned to the user. On Claude Code a `general-purpose` worker dispatched WITHOUT `model` gets its lane tier from UKit (`ukit-small-task-maintainer` has no shell); on omp use its role agents; on Codex there is no subagent binding and the main session does the work. Delegation must make work faster: dispatch independent subtasks in parallel (several Agent calls in one message), give each worker one complete self-contained brief, keep work inline when a hand-off costs more time than the work (trivial mechanical edit, single-call answer, Opus's own sign-off fix), and never chop one coherent change into sequential worker steps. Quality first, then speed, then tokens; Opus keeps plan, root cause, review verdict and acceptance. Deep-thinking / high-focus work (root cause of non-obvious failures, architecture/design/tradeoffs, security, concurrency, review and final sign-off) stays on Opus, inline or via `ukit-deep-reasoner` on Claude Code (Codex has no such agent: use the smart tier, where available); Sonnet (code) is for everyday routine implementation only. When unsure whether work is routine, keep it on Opus; when Opus itself is undecided, consult the Sol advisor (`node .claude/ukit/runtime/sol-review.mjs advise ...`, where available).
- Subagents and delegated workers on any engine: without a `<ukit_project_important>` block in context, read the root `PROJECT_IMPORTANT.md` before project work — its rules bind delegated work exactly as the main session.

## Sol Advisor (cross-check)
- Sol (Codex CLI, read-only, alias `solReview.reviewerModel`) is an independent advisor at any stage: `node .claude/ukit/runtime/sol-review.mjs advise --stage <understanding|planning|implementation|debugging|testing|completion|review> --question "<specific question>" [--file <path>]... [--evidence-file <test output>]`. It sees the prompts, rules, task state, diff and findings — ask the real question, never paste the transcript. **Default is NOT to call** — only on real uncertainty you cannot settle: unclear ask · non-obvious choice · risky change · two failed debugging attempts, an unexpected test result or regression · a long/changed prompt · before claiming a risky task complete; never on small/clear tasks or with an unchanged question.
- Weigh the advice against the user's prompts: adopt, adapt or decline with evidence — the decision is yours; never obey blindly or expand scope. Record outcomes on the next call (`--resolve F-xxxxxxxx` / `--dismiss F-xxxxxxxx --note "<why>"`); fix or reason away critical findings before completion. Advisory only: no gate, never approval; Sol never edits, commits or publishes. Owner STOP wins. `unavailable` (timeout, quota, auth, no Codex CLI) → never wait for a reset: continue with your own checks, mention the gap. `/ukit:sol-review <goal>` (or plain words: "cho Sol review…", "nhờ Sol phản biện") runs bounded advisor rounds per its command file (UKit re-attaches it automatically); completion rests on the goal and mandatory evidence, never on a Sol verdict.
- **Owner speaks plain language — never make them retype:** never tell the owner to retype a slash command, copy a path or type a fixed phrase. Within the task the owner gave, decide and continue (Recommended option); ask Có/Không only for a decision outside that scope.

## Adaptive Autonomy
<!-- RULE: AUTO-01 -->
- `autonomy.level` in `.ukit/storage/config.json`: `conservative` | `balanced` (default) | `free-run` | `vibecode` (one prompt to a finished result; stops only on completion evidence, a real blocker or a dangerous-command decision).

## Unattended Completion Loop
<!-- RULE: UNATTENDED-01 -->
- `orchestration.permissionMode: unattended` = no human in the loop — UNDERSTAND → PLAN → IMPLEMENT → VERIFY → FIX → REVERIFY → COMPLETE; after each step the executor runs the next eligible one; the Stop completion gate applies.
- UKit workflow phases are not host permissions: host permission mode remains user-owned (Bypass, Default/Ask, Plan). PLAN is not a request to enter host Plan Mode; no mode switch unless the user explicitly asks. Respect host approval and managed policy; never restore an older mode over a newer user choice; subagent mode must not change the parent or another session.
<!-- RULE: UNATTENDED-02 -->
- `maxAttemptsPerFailure: 2`, `maxRecoveryStrategies: 2` distinct fix strategies before reassessing — retry once, then fix the cause differently; never loop one strategy.
<!-- RULE: UNATTENDED-03 -->
- BLOCKED only on true external blockers: missing credentials/permissions, dead service, unreachable network/API, or a genuine requirement conflict that needs an owner decision. Test failures, lint errors, review findings, plan findings, ambiguity within scope are NOT blockers — feed FIX (bounded strategies, then replan) and continue independent scope tasks.
<!-- RULE: UNATTENDED-04 -->
- A deny (hook/gate/permission) never becomes a question: pick the next safer alternative for the intent, record the substitution. Never emit "do you want me to…" — decide and proceed.

## 3-Tier Model Routing
<!-- RULES: TIER-01 TIER-02 -->
**Internal only — users keep natural language; no new commands.**

| Tier | Alias | Claude model |
|------|-------|--------------|
| lite | `unic-lite` | claude-haiku |
| code | `unic-code` | claude-sonnet |
| smart | `unic-smart` | claude-opus |

- A tier binds via an agent's `model:` field (`.claude/agents/*.md`; omp `.omp/agents/*.md` via `modelRoles`) or, on Claude Code, via UKit's inherit bind (`updatedInput.model` on a dispatch with no `model`; project `.claude/agents` files only — user-level agents without a model stay unbound) — the session model never changes mid-turn. Contract map: `tiny-fix` → lite · `local-fix`/`local-build`/`shared-edit`/`find-cause`/`map-impact` → code · `review-release` → smart; escalation: same file/symbol failing `debugLoopThreshold` (2) → one tier up, cap `smart`. `unic-vision` = capability lane (not cost) — never guess images; route to `ukit-vision-analyst`. Default main = Tier 3 (`opus`): it directs and is accountable — plans, dispatches workers, reviews all their output, signs off, fixes or dispatches missing work. Light/low-thinking tasks (reads, searches, summaries, logs, run-and-report, typos, labels, version bumps, changelog/doc entries, git sync) → lite worker (Haiku); implementation, bug fixes, refactors, tests and everyday standard work → code worker (Sonnet); judgment (plan, root cause, review verdict, acceptance) stays with Opus. Unnamed built-in dispatches (no `model`) get their lane tier from UKit via `orchestration.bindInheritingDispatch` (default on, Claude Code only); dispatch independent work in parallel with one complete brief per worker and keep work inline when a hand-off costs more than the work. Opus verifies each result with fitting evidence (diff + tests, command output/exit status, target state), does in-scope follow-up (callers/mirrors, docs, tests) without asking or growing scope, and answers for the final result; owners pin another main in `settings.local.json`.

## Project Owner Instructions — Codex

When running in Codex, read and follow the root
`PROJECT_IMPORTANT.md` before doing project work. It is the canonical
project-owner instruction source. Do not copy its contents into this file.
If it is missing or unreadable, state that limitation and continue with the
remaining project instructions.

Codex has no hooks, so these gates are yours: `ukit mission capture "<prompt>"` per user request, `ukit mission restore` at session start, `ukit mission restore --full` after a context reset (a plain repeat only prints a short pointer), `ukit mission verify <AC-n|T-n|all> <kind> <ref>` (kind `test` needs `--run`: records the exit code), `ukit mission close-check` before finishing, `ukit mission reply-check --playbook <id> "<reply>"` before a playbook reply; `ukit mission dispatch start <id> "<English brief>"` before a subagent (exit 1 = over the cap: do not spawn), `dispatch end <id>` after; `ukit mission guard "<the command>"` before `git commit`/`git push`/`git tag` or a publish (exit 1 = refused: do not run it); background shells: `ukit mission job start <id> "<command>"` / `job end <id> [completed|failed|killed]`.
<!-- RULE: OWN-01 -->
## Skills
- Canonical skills: `.claude/skills/`; adapter mirrors may exist (`.codex/skills/` → symlink). **omp** reads `.claude/skills/` via its `claude` provider.

## Project Snapshot
- Project: {{project.name}} | Root: {{project.root}} | Packs: {{project.stack}} | PM: {{runtime.packageManager}} | OS: {{runtime.os}} | Node: {{runtime.nodeVersion}} | Provider: {{providers.unic}}

## Working Rules
- Keep scope tight; smallest correct change set; reuse existing code (same-cause siblings are in scope, EXEC-05). Update `docs/WORKLOG.md` after significant work; source contradicts docs → update docs. Use `{{runtime.packageManager}}`.

## DuraOne Skill — Conditional Activation
<!-- RULE: DURA-01 -->
DuraOne skill chỉ active khi pack `duraone` được cài hoặc `.claude/skills/duraone/SKILL.md` tồn tại — khi active, đọc SKILL.md + references trước khi code; khi không, dùng generic standards + index patterns.

## Completion Checklist
- Requirements implemented · Same-cause siblings fixed · No unrelated changes beyond reported EXEC-05 fixes · Verification run by you + reported · Docs updated when source truth changed.

## Handoff Fullstack Rules
<!-- RULE: HAND-02 -->
- `docs/AI_HANDOFF/RUN.md` là run cursor có thẩm quyền; `Phase:` ≠ `done`/`blocked` = run còn sống — tiếp tục bước `Next:` (riêng cursor này không chặn Stop; kết thúc lượt không phải hoàn thành). Chỉ `HANDOFF FULLSTACK COMPLETE`/`BLOCKED` kết thúc run; resume chỉ tiếp tục frozen scope khi `Paused: no` và session sở hữu run (resume marker hoặc `/ukit:handoff-fullstack`), không tự inject ở startup/clear mới. Kết thúc cycle: docs sync → archive completed-only `ARCHIVE/cycle-NN/` → `Phase: done`; `handoff-clear` khi còn việc mở đặt `Paused: yes` (không mint completion, không xóa cursor). Chi tiết: `docs/AI_HANDOFF/RULES.md`. Trước khi stop: reconcile task/AC/findings/jobs/independent work/integration/release/consumer/pause/blocker. Turn wait ≠ run done; blocker chỉ release khi không còn READY independent work.

## Handoff Planning Gates
<!-- RULE: HAND-03 -->
- Tasks born `needs_breakdown` flip to `ready` only with the validator's `VERDICT: ok` on disk (`node .claude/ukit/index/task-budget-validator.mjs --record <task.md>`), `PLAN_REVIEW: Approved` in PLAN.md and `node .claude/ukit/index/ready-gate.mjs <root>` printing `READY_GATE: ok`. Owner documents: `node .claude/ukit/index/source-snapshot.mjs <original> docs/AI_HANDOFF/SOURCE.md` before planning reads them (else `source snapshot MISSING`). Work lands via `node .claude/ukit/index/land-worktree.mjs` (land receipt); overwriting PLAN/SPEC/LEDGER needs an `amendments/rev-<NN>/` copy (`node .claude/ukit/index/amend-guard.mjs`). All bare single `node` commands — no `cd`, no `$()`, no compounds.

## Compact Instructions
Compact giữa handoff run: giữ goal, RUN.md path + phase, task inventory + task đang làm, `Next:` step, blockers, verification evidence, commits, worktree/copy-back state, "compact không phải completion". Sau compact: đọc lại RUN.md + INDEX.md rồi chạy `Next:`.
{{codegraphSection}}
