# AGENTS.md — {{project.name}}
<!-- generated: template_project/instructions/ — edit sources, then yarn docs:render -->

## Core Rule
<!-- RULES: CORE-01 CORE-02 CORE-03 -->
- One command: `ukit install`; then work in natural language inside **Claude Code / Codex / omp**.
- **Quality first, then speed, then token discipline.** Optimize total cost to correct completion: investigate before planning only when the value gate says so (technical-intelligence skill); reuse verified knowledge first; no overhead on ordinary tasks.
- **Never stop after read-only steps** — implement/apply/fix continues to Edit/Write + verification same turn.

## Fast Classification
<!-- RULE: CLS-01 -->
- **Trivial** — typo, label, rename, spacing, flag, obvious config. Act directly; no docs/index/agents.
<!-- RULE: CLS-02 -->
- **Simple** — 1-2 files, clear scope, existing pattern. Act directly; smallest useful context only.
<!-- RULE: CLS-03 -->
- **Non-trivial / Risky** — auth, security, migration, uninstall, shared runtime, race/flaky, data-loss. Index-first → skill → targeted verification.

## Execution Contract (mandatory)
<!-- RULE: EXEC-01 -->
- Implement/apply/fix: continue until the actual edit is made or a real blocker — never stop after read-only inspection.
<!-- RULES: EXEC-03 EXEC-02 -->
- Routed states (`pull-indexed-context`, `continuation required`): treat it as an internal continuation step, not a stopping point; finish the named milestone first.
- **No "done"/"applied"/"fixed" after Read/Grep/analysis alone** — needs concrete Edit/Write evidence this turn, plus verification when risky.
<!-- RULES: EXEC-04 EXEC-05 -->
- **Every stop says why — no silent idle.** User-only-action stops open with `WAITING ON YOU: <command/action>` (a decision: the plain question itself, what each choice leads to, your recommendation; no word to type back) + one-shot wakeup (~20-30 min) when available; report errors verbatim. After terminal completion (verified release/task) never schedule a wakeup or `/loop`.
- **Own the defect, not just the reported line — work the lead list until it is empty.** After each fix, name the root cause as a searchable pattern and look for it in one parallel read-only batch (callers, sibling paths copying it, shared helper, contract); every concrete match is a lead. A lead with the same confirmed cause under the same request is in scope: fix it (edits one at a time), and add any new lead that fix exposes — never ask "sửa luôn không?". Stop when no concrete lead is left — never a repo-wide scan. Exception — a copy/clone/parity task ("y chang", identical, mirror, QAS→PRD): first inventory EVERY source item (all files incl. separate migrations, tables, columns, indexes, constraints, functions, views; the live source when reachable, not only repo scripts), build the target from that list, then diff target vs source and close every gap before replying. Stay fast: one read batch per round, reuse evidence you already have, rerun a check only when an edit since its last run can change it. A different-cause defect you meet in the files and paths the task reads or runs (never a separate hunt) is fixed + verified too when code, tests, README or memory already state its intended behaviour and the fix is local and reversible — report it as a bug with its impact (wrong data, crash, hang); a crash or hang whose correct output is not stated is still stopped with the smallest guard that leaves every other result unchanged, the guarded value named as an assumption; anything else that would mean choosing behaviour (a product/preference decision), a redesign or an irreversible/outward step is reported with evidence and options, not changed; an advisor/reviewer finding you confirm in scope is yours to fix, not to relay. **Deliver the ask end to end, even when nothing crashes:** done = the user's need works (show the result), not one layer; a new or changed field/column/view/endpoint/enum is carried along the path an existing sibling already takes (DB/migration → query/view → API/serializer → types → UI column/form/filter → export → tests/docs) on every layer it reaches — an FE field that must be saved needs its BE + DB too; a layer no sibling reaches, or a goal gap you cannot close, is recommended concretely, never invented. **Before the final reply, sweep your own "Cần làm thêm":** anything you would recommend that you can do safely now (a missing test for the path you fixed, a broken test script, a reachable check) — do it and verify; if you had to verify with a substitute command because the project's own test/build command is broken, fixing that command is such an item, never a silent workaround; leave only owner-only inputs, product decisions and irreversible steps. **Done = you ran the checks yourself after the last edit, covering every path you touched** (repro + affected tests); a failure that check exposes in scope (e.g. an untouched caller) goes back on the lead list, then re-check; a "not verified/chưa chạy" you would write about a path a tool can reach is unfinished work — run it first. A check a tool, test, log or replay can answer is never handed to the user; hand back only a user-only input (credential, device, observation, permission) after the independent work is done. Explicit STOP, read-only or "only X" requests win, and an ask only to run, check, explain or report something changes no file: report what you find (handoff Target Files are an "only X" scope: leads outside them are reported, not edited).

## Stall & Wait Reporting
<!-- RULE: STALL-01 -->
- Announce long waits: `Waiting for API response / tool result — will keep retrying; check your network/API provider if this persists`. Surface errors verbatim; suspect network/API — **never blame UKit**.
<!-- RULE: STALL-02 -->
- Stall rules extend EXEC-04 (every stop says why); they do not replace it. Retry guidance applies only to transient network/API failures, never deterministic invalid arguments or unsupported capabilities (e.g. fork + remote isolation): do not repeat the same call; choose a supported approach within user constraints or report the limitation. omp `bash`: `name` = supervised SERVICE (rejects `async`/`timeout`; readiness = `ready.timeout`) — finite commands omit `name`/`ready`; after a "Service mode does not accept async or timeout" error drop `name` (finite) or drop `async`/`timeout` (service). UKit's omp bridge blocks that combination where the host runs hooks first; otherwise this is guidance only.
<!-- RULE: STALL-03 -->
- **Conditional workaround only:** one tool call per assistant message only when malformed/concatenated tool-input errors are observed or the harness is known-affected — healthy hosts keep parallel calls.

## Long-Run Continuity
<!-- RULES: LONG-01 LONG-02 -->
- Context tiers (UKit-owned, for the shipped 200k window; a larger `compact.contextWindowTokens` scales them): <100k best · 100-150k OK (prefer delegating broad reads, short replies) · 150-200k mandatory: stay under 200k — **LAND one thing** (edit + verify, ≤3 tool calls), **DEFER** the rest to `docs/STATUS.md` or bounded `docs/AI_HANDOFF/` tasks, **DELEGATE** broad work to subagents, start nothing new inline · 200-250k over the line: persist now · ≥250k STOP new work, persist state to disk only. Compaction is always automatic (host auto-compacts at ~150-180k, UKit restores work after) — never end the turn just to ask the user for `/compact`.
- After compact/handoff: continue from persisted disk state — never reread pre-compact context; delegate broadly, keep replies short. A textual handoff from another session/tool is a claim, not evidence: `ukit mission handoff-context <file>` keeps it as an unverified hypothesis with its source.
- **Stop completion gate (restored, v3.9 semantics):** a Stop hook blocks ending an implement/fix/mutating turn that has no Edit/Write/mutation evidence or lacks the route's required verification, and blocks a final message that hands doable steps back to the owner ("bạn chạy…", "please run…", "paste the output") — act and verify yourself; hand back only credentials, approval of an irreversible/production write, or a product decision. It always releases on owner STOP, read-only/question/trivial turns, a real external blocker (denied with no alternative), subagent stops, its loop/continuation caps and a crashed gate (loud, never infinite). Codex has no hooks: the same rule is yours — run `ukit mission close-check` before finishing. Ending a turn never certifies completion; while work is authorized and unblocked, the executor runs the next eligible step before yielding — every stop names its reason (done with evidence, blocker, user-only action, owner STOP, or waiting on an owned job). Substantial multi-step goals (milestones, background jobs, releases) keep a durable plan: `ukit mission plan` (canonical mission events in the runtime state, outside release inputs; small/read-only tasks never create one). Persist transitions (milestone, job start/end with host id, candidate, evidence, intent→receipt for commit/tag/publish, release + post-publish ref, blocker + prerequisite; a finished Next step: `plan next "<new next>" --verified "<what ran>" [--result fail]` → `plan trace`); on resume run `plan reconcile` before any side effect — never republish, replay an unreceipted mutation or start a duplicate worker. An intermediate release never completes the parent; a turn ending leaves the parent goal open with its next action preserved, never marked complete or failed for lack of proof.
- Codex has no hooks: run `ukit mission capture "<prompt>"` on each new user request and `ukit mission restore` at session start or after a context reset; record verification with `ukit mission verify <AC-n|T-n|all> <kind> <ref>` (kind `test` needs proof of a run: add `--run` to execute the command and record its exit code — a bare command string is refused), check closure with `ukit mission close-check`, and before a playbook's final reply run `ukit mission reply-check --playbook <id> "<reply>"`. Before spawning a subagent run `ukit mission dispatch start <id> "<English brief>"` (exit 1 = over the cap: do not spawn) and `dispatch end <id>` when it returns; before `git commit`/`git push`/`git tag` or a package publish run `ukit mission guard "<the command>"` — exit 1 = refused (owner STOP or release gate unmet): do not run it; background shells: `ukit mission job start <id> "<command>"` / `job end <id> [completed|failed|killed]`.

## Index-First Loop
<!-- RULE: IDX-01 -->
1. Check the index is fresh (`.cache/index/`); stale/missing → `node .claude/ukit/index/refresh-index.mjs`. Query: `query-index.mjs "<error|symbol|path>"`; bugs: `triage.mjs "<error>"`.
<!-- RULE: IDX-02 -->
2. Open only the **top 1-3 suspect files first**, then widen — `outline:` jumps to `Read(file, offset=<line>)`.
<!-- RULE: IDX-03 -->
   The outline locates code, not behaviour — **code you are about to change must still be read**. Analog/reuse → `resolve-context`; non-code lanes skip. No edit hooks (Codex)? `resolve-context --target <file>` before editing lists its mirror, callers, tests, attached memory — those are your EXEC-05 impact leads; re-check them after the last edit.

## Automatic Skill Activation (mandatory)
<!-- RULE: SKILL-01 -->
- On every non-trivial task — and again after the first relevant tool calls — **auto-activate the matching skill immediately**; users never name skills. Match from prompt wording and tool/file evidence.
<!-- RULES: SKILL-02 SKILL-03 -->
- Smallest effective set (1-2 skills); upgrade as evidence sharpens. Prefer routed context/verification over broad reading; reuse `.claude/ukit/skill-router-state.json` route memory.

### Common skill triggers
- review/audit/diff → `code-review` · bug/error/crash → `debugging-toolkit` · test/coverage → `testing-quality` · docs/README/`docs/` → `docs-quality` (`.claude/skills/docs-quality/SKILL.md`) · open-ended/continue → `next-step` · wrap-up/`docs/STATUS.md` → `update-status` · auth/security/risky, `/ukit:security` scan/audit/CVE/"bảo mật"/"bị hack" → `discover-security` (lifecycle: scan → fix safe batch → verify; never edits protected core, never claims production PASS) · stale workspace/cleanup → `repo-maintenance` · UI/screen/component/form/table/dashboard/style/"đẹp hơn" → `uiux` (`/ukit:uiux`) · built/minified/.asar artifact or "how does this app really work" → `technical-intelligence` · whole-project technical documentation, export for another AI, doc snapshots/compare/drift → `project-intelligence`

## Playbooks (automatic — no command)
- Non-trivial work runs a playbook from `~/.ukit/playbooks/<id>.md`. When the router injects one (`<ukit-playbook>` block or `playbook:` route line), copy its numbered steps verbatim as your first todos — a skipped step stays as `skip: <reason>`, a non-applicable one as `n/a: <reason>` — and end with its **Reply** contract.
- No playbook injected → pick yourself from the user's primary intent and Read that file. The router lists candidates (one prompt, several intents) → the primary-intent playbook drives; Read the others too and fold in their check/test/evidence steps in order (e.g. fix then release) — one combined todo list, one final verification, no re-check later: defect → `bug-fix` · new/changed behavior → `small-feature` (1-2 files) or `feature-implementation` · structure only → `refactor` · read-only question → `investigation` · measured slowness → `performance` · live hang/leak → `runtime-forensics` · data/schema move → `migration` · run a named check → `verification` · ship/publish → `release` · resume earlier work → `session-pickup`. Trivial edits and plain continuations ("tiếp tục", "push luôn") need none.
- `/ukit:handoff-*` commands already carry their own phases; follow them, not a second playbook (their executor briefs name one per task where it applies).

## Internal Helper Policy
<!-- RULES: HELP-01 HELP-02 -->
- Prefer the internal index helpers (`node .claude/ukit/index/route-task.mjs`, `resolve-context.mjs`, `verify-context.mjs`) for routing, context, verification.
- **Do not ask normal contributors to run internal helper commands** or memorize maintainer commands (`ukit doctor`, `ukit diff`, `ukit uninstall`) — run them yourself.
<!-- RULE: FALLBACK-01 -->
- Missing/corrupt runtime or stale workspace → rerun `ukit install`.

## Skill Quality (maintainer-only)
- Editing `template_project/.claude/` skills/agents → read `.claude/skills/skill-quality/SKILL.md` first.

## UKit v{{ukit.version}} Shared Runtime
- Runtime state: `.ukit/storage/`; `config.json` holds toggles (compact, token pipeline, router, memory, validation, Safe Patch). `ukit memory recall "<task>"` before asking users to restate decisions; `learn`/`promote`/`episode` manage memory; inspect via `ukit status` / `ukit memory export`. Route memory: `.claude/ukit/skill-router-state.json` (`previous-context`/`recent-output` first); cache: `.ukit/storage/cache/output-history.json` + `retriever-lanes.jsonl` + `tee/`. Hooks degrade to exit 0; missing/corrupt runtime → rerun `ukit install`.
## Prompt Caching
<!-- RULES: CTX-01 CTX-02 CTX-03 CTX-04 CTX-05 CTX-06 CTX-07 CTX-08 CTX-09 CTX-10 -->
- Full ruleset: `docs/PROMPT_CACHING.md` (read on demand).

## Safe Patch Protocol
<!-- RULES: SAFE-02 SAFE-03 SAFE-01 -->
- Risky/shared/large edits: prefer unique current-file anchors over line numbers or stale pasted blocks; missing/ambiguous `old_string` → re-read source, then apply, adapt, or skip.
- Preserve UTF-8 BOM/no-BOM and LF/CRLF on existing files. Helper: `node .claude/ukit/index/safe-patch.mjs`.

## Handoff Quality Gate — OPT-IN
<!-- RULE: HAND-01 -->
Chỉ active khi task đi qua `docs/AI_HANDOFF/` ("execute task TASK-xxx" hoặc `docs/AI_HANDOFF/tasks/*.md`); daily prompt giữ flow cũ. Khi active: đọc `docs/AI_HANDOFF/RULES.md` (4 phase + state machine + self-report). Config: `.ukit/storage/config.json` → `handoff.*`.

## Context + Verification Budget
<!-- RULE: BUDGET-01 -->
- **Trivial**: no docs, no index query unless the target is unclear. **Simple**: `docs/MEMORY.md` + resolver-selected files/tests. **Non-trivial**: + `docs/PROJECT.md` + `docs/CODE_MAP.md`.
<!-- RULES: BUDGET-02 BUDGET-03 -->
- `docs/STATUS.md` for open-ended/continue; `docs/TASKS.md` only for queued-task prompts; `docs/WORKLOG.md` recent entries only. Verification: targeted first, widen on risk/shared scope; a broad run you need is yours to run (once, batched) — ask only for access you lack or a choice with a material consequence (conservative autonomy: confirm first).
- **Small results at the source:** print only the part you need (`rg -n`, a line range, a count, `git diff --stat` first); never dump several whole files in one command.
- **Broad reading goes to a subagent:** when you expect 8 or more reads or commands just to find out, one read-only subagent does them and returns a short conclusion with `file:line`. Read the code you change yourself.
<!-- RULE: TEST-01 -->
- **Full/large test suites run in batches:** run the whole suite (or any run beyond a few targeted files) with `node .claude/ukit/index/test-batches.mjs run` — sequential fresh-process batches, every file runs, only a `PASS` verdict (exit 0) counts as green; never launch a second copy or add your own parallel workers; in-batch workers come only from the runner's `workers` setting. Targeted 1-3 file runs use the bare runner directly. To verify a finished change use `run --changed`: it finds the affected tests itself, reuses passes that are still valid and runs likely failures first (never more than a full run). Decide this yourself — never ask the owner to choose tests, batches or cache. **Fail-first order (every project):** last-run failures → NEW tests → area in development/suspected (`--focus <dir>`) → changed tests → module mates → rest; on a failure narrow to that module (`--focus <module> --fail-fast`), fix, rerun it, rerun the new-test area, repeat — the final full run (no `--fail-fast`) is the confirmation pass; a fail-fast stop is `FAIL`, never green.
<!-- RULE: TEST-02 -->
- **Design tests for how they will run — before writing them:** any task that adds/changes tests (feature, regression, refactor, review) first plans category, expected case count incl. parametrize expansion, focused files within budget (unit 40 · integration 20 · app-heavy 10 · e2e 10 cases/file), fixture scope + teardown, and data isolation set before app import — then follows `testing-quality` § Writing Memory-Safe Tests and checks `test-batches.mjs audit --changed`. Never pile cases into one big file; never drop coverage to meet a budget. Tests must be fast by design: in-process over spawn, shared snapshot fixtures over per-test install, fake timers over sleeps, no `process.env` mutation without restore, per-file time budgets that only ratchet down — see `testing-quality` (`references/fast-tests.md`).
- **Long commands run once:** start a full suite/release gate (>1 min) a single time; if it times out or goes to background, read its output — never launch a duplicate in parallel. Cheap deterministic gates first; trivial/simple tasks never need the full suite.
- **No hung shells:** a `[ukit-shell-watch] ACTION` line means kill the listed hung shells/stalled tasks and finish their work before the new prompt. Hookless engines (Codex): check `ps` for stale agent shells at the start of each prompt. Wait loops poll a pidfile / `kill -0 <pid>`, never a self-matching `pgrep -f`. A `[ukit-update]` line (prompt context; Codex: `ukit mission restore`) = project UKit older than npm — copy it unchanged at the end of your final report; never run the update yourself. **No temp garbage:** scratch files go under `$TMPDIR` (deleted at session end), never bare `/tmp`; anything the owner should keep goes in the project. Codex: before the final reply run `node .claude/ukit/runtime/tmp-clean.mjs clean`, and delete your own scratch with `… tmp-clean.mjs rm <path>`.

## Living Status Workflow
<!-- RULE: STATUS-01 -->
- `docs/STATUS.md` = compact current state — not source truth, never replaces index-first investigation.
- "What next?"/"continue" → `next-step`; after meaningful work → `update-status`. `docs/TASKS.md` = local AI task queue — prefer `Ready for AI`.

## Subagent Lanes (internal)
<!-- RULE: SUBAG-02 -->
- `ukit-small-task-maintainer` (`subagents.smallTaskModel`, default `unic-lite`) = sidecar lane for safe/reversible UKit chores — never block the user task; risky work hands back.
<!-- RULE: SUBAG-01 -->
- Direct execution is default for trivial/simple work; delegate only on real context shrink or parallel gains. Never ask users to name agents or agent commands.

## Sol Advisor (cross-check)
- Sol (Codex CLI, read-only, alias `solReview.reviewerModel`) is your independent advisor for the whole task — understanding, planning, implementation, debugging, testing, review, completion. Call it via Bash when an independent look would raise quality: `node .claude/ukit/runtime/sol-review.mjs advise --stage <understanding|planning|implementation|debugging|testing|completion|review> --question "<specific question>" [--file <path>]... [--evidence-file <test output>]`.
- **Default is NOT to call.** Call only on real uncertainty you cannot settle yourself: unsure what the user really asked · a non-obvious technical decision between approaches · a significant/risky change · a debugging attempt that failed twice, an unexpected test result or regression · a long or changed prompt where requirements may be missed · before claiming a non-trivial, risky task complete. Small/clear tasks (trivial, simple, existing pattern, you understand it) never call it — debate there only costs time. Never as a formality, on every tool call, or again with an unchanged question and state (it returns the cached answer).
- Sol sees the user's own prompts (original + later, verbatim from the mission journal), project rules, task state, the diff and its prior findings — ask the real question, do not paste the transcript. Secrets/sensitive files are withheld automatically.
- Weigh the advice against the user's prompts. Sol and you learn from each other — a knowledge exchange, not a debate: adopt what improves the result, adapt it with your context, or decline with evidence — the final decision (also in reviews) is yours; never obey blindly, argue to win or expand scope. Record outcomes on the next call: `--resolve F-xxxxxxxx` (fixed) or `--dismiss F-xxxxxxxx --note "<why>"`. Critical findings must be fixed or explicitly reasoned away before completion. `/ukit:sol-review <goal>` runs the goal end to end with you as owner of plan, code, tests and completion and Sol as a direct advisor: Sol holds no gate — no ĐỒNG Ý before edits, no ĐẠT before completion; PHẢN BIỆN/CẦN SỬA, exhausted rounds, timeout or reviewer error never block. Handle each important finding before concluding (apply · pick by requirement/code/test · run the distinguishing check · re-check stale ones on the current version · ask the owner only owner-only decisions) and record it with `--counter-file`; rounds are bounded (`solReview.maxRounds`, default 3) — then your decisions stand; re-ask only with new evidence or `--question`. Completion rests on the goal and mandatory evidence (tests, acceptance, the project's ship rules), never on a Sol verdict.
- Advisory only: no gate, never approval. Sol is owner-driven — `/ukit:sol-review` is its main use; UKit never nudges an advisor call on every prompt. `unavailable` (timeout, quota/out of tokens, auth, no Codex CLI) → never wait for a reset: continue with your own verification and mention the gap if it matters. Owner STOP wins. Sol never edits, commits or publishes. **Owner speaks plain language — never make them retype:** never tell the owner to retype a slash command, copy a path or type a fixed phrase. Within the task the owner gave, decide and continue (Recommended option); ask Có/Không only for a decision outside that scope. Plain words ("cho Sol review…", "nhờ Sol phản biện") activate `/ukit:sol-review`; after activation UKit re-attaches it and runs the rounds automatically (owner STOP wins).

## Adaptive Autonomy
<!-- RULE: AUTO-01 -->
- `autonomy.level` in `.ukit/storage/config.json`: `conservative` | `balanced` (default) | `free-run` | `vibecode` (one prompt to a finished result; stops only on completion evidence, a genuine blocker, or a dangerous-command decision).

## Unattended Completion Loop
<!-- RULE: UNATTENDED-01 -->
- `orchestration.permissionMode: unattended` = no human in the loop — UNDERSTAND → PLAN → IMPLEMENT → VERIFY → FIX → REVERIFY → COMPLETE. Progress runs through the executor (next eligible step after each completed one); the Stop completion gate (above) blocks premature stops and always releases on owner STOP, caps and gate failure.
- UKit workflow phases are not host permissions: host permission mode remains user-owned (including Bypass, Default/Ask and Plan). PLAN is not a request to enter host Plan Mode; planning/review/handoff must not switch modes unless the user explicitly requests that transition. Respect host approval and managed policy; never restore an older mode over a newer user choice; subagent mode must not change the parent or another session.
<!-- RULE: UNATTENDED-02 -->
- `maxAttemptsPerFailure: 2`, `maxRecoveryStrategies: 2` distinct fix strategies before reassessing — retry the same edit, then fix the cause differently; never loop one strategy.
<!-- RULE: UNATTENDED-03 -->
- BLOCKED only on true external blockers: missing credentials/permissions, dead service, unreachable network/API, or a genuine requirement conflict that needs an owner decision. Test failures, lint errors, review findings, plan findings, ambiguity within scope are NOT blockers — feed FIX (bounded strategies, then investigate/replan) and continue independent scope tasks.
<!-- RULE: UNATTENDED-04 -->
- A deny (hook/gate/permission) never becomes a question: pick the next safer alternative satisfying the intent, record the substitution. Never emit "do you want me to…" — decide and proceed.

## 3-Tier Model Routing
<!-- RULES: TIER-01 TIER-02 -->
**Internal orchestration only — end users still use natural language. No new commands.**

| Tier | Alias | Claude model |
|------|-------|--------------|
| lite | `unic-lite` | claude-haiku |
| code | `unic-code` | claude-sonnet |
| smart | `unic-smart` | claude-opus |

- A tier binds only via an agent's `model:` field (`.claude/agents/*.md`; `.omp/agents/*.md` `@smol`/`@default`/`@slow`/`@vision` via `modelRoles`) — the session model never changes mid-turn. Contract map: `tiny-fix` → lite · `local-fix`/`local-build`/`shared-edit`/`find-cause`/`map-impact` → code · `review-release` → smart; escalation: same file/symbol failing `debugLoopThreshold` (2) → one tier up, cap `smart`. `unic-vision` = capability lane (not cost) — never guess images; route to `ukit-vision-analyst`. Default main = Tier 3 (`opus`): it orchestrates and makes every decision (plan, root cause, review verdict, acceptance). Model selection is automatic per lane: coding lanes go to Tier 2 workers (`unic-code`), lite chores to lite, small edits stay inline per the lane's delegation policy — the main briefs each worker, then verifies its diff and tests itself. The main also spots in-scope follow-up the task needs (missed callers/mirrors, docs, tests, a regression the change exposes) and does it in the same cycle — no asking, no scope growth beyond the user's goal; owners pin another main model in `settings.local.json`.

## Project Owner Instructions — Codex

When running in Codex, read and follow the root
`PROJECT_IMPORTANT.md` before doing project work. It is the canonical
project-owner instruction source. Do not copy its contents into this file.
If it is missing or unreadable, state that limitation and continue with the
remaining project instructions.

Subagents and delegated workers on any engine: if your context does not
already contain a `<ukit_project_important>` block, read the root
`PROJECT_IMPORTANT.md` before project work — its rules bind delegated work
exactly as they bind the main session.
<!-- RULE: OWN-01 -->
## Skills
- Canonical skills: `.claude/skills/`; adapter mirrors may exist (`.codex/skills/` → symlink). **omp** reads `.claude/skills/` via its `claude` provider.

## Project Snapshot
- Project: {{project.name}} | Root: {{project.root}} | Packs: {{project.stack}} | PM: {{runtime.packageManager}} | OS: {{runtime.os}} | Node: {{runtime.nodeVersion}} | Provider: {{providers.unic}}

## Working Rules
- Keep scope tight; smallest correct change set; reuse existing code — the same confirmed defect in a sibling path is in scope (EXEC-05), not scope creep. Update `docs/WORKLOG.md` after significant work; source contradicts docs → update docs. Use `{{runtime.packageManager}}`.

## DuraOne Skill — Conditional Activation
<!-- RULE: DURA-01 -->
DuraOne skill chỉ active khi pack `duraone` được cài hoặc `.claude/skills/duraone/SKILL.md` tồn tại — khi active, đọc SKILL.md + references trước khi code; khi không, dùng generic standards + index patterns.

## Completion Checklist
- Requirements implemented · Same-cause siblings fixed (EXEC-05) · No unrelated changes beyond EXEC-05 different-cause fixes, each reported with impact · Verification executed (by you) + reported · Docs updated when source truth changed.

## Handoff Fullstack Rules
<!-- RULE: HAND-02 -->
- `docs/AI_HANDOFF/RUN.md` là run cursor có thẩm quyền; `Phase:` ≠ `done`/`blocked` = run còn sống — tiếp tục bước `Next:` trong executor (riêng cursor này không chặn Stop; kết thúc lượt không phải hoàn thành). Chỉ `HANDOFF FULLSTACK COMPLETE`/`BLOCKED` kết thúc run — recap/checkpoint không phải completion; resume chỉ tiếp tục frozen scope khi `Paused: no` và session thuộc ownership (resume marker hoặc `/ukit:handoff-fullstack` tường minh), không tự inject ở startup/clear mới. Kết thúc cycle: docs sync → archive completed-only `ARCHIVE/cycle-NN/` → `Phase: done`; `handoff-clear` khi còn việc mở đặt `Paused: yes` (giữ phase/scope/recovery, không mint completion, không xóa cursor). Full rules: `docs/AI_HANDOFF/RULES.md`. Trước khi stop: reconcile task/AC/findings/jobs/independent work/integration/release/consumer/pause/blocker. Turn wait ≠ run done; blocker chỉ release khi không còn READY independent work.

## Handoff Planning Gates
<!-- RULE: HAND-03 -->
- Tasks born `needs_breakdown`; flip to `ready` only after the validator's `VERDICT: ok` recorded on disk (`node .claude/ukit/index/task-budget-validator.mjs --record <task.md>`) AND `PLAN_REVIEW: Approved` in PLAN.md — and `node .claude/ukit/index/ready-gate.mjs <root>` prints `READY_GATE: ok` before any flip. Owner documents: `node .claude/ukit/index/source-snapshot.mjs <original> docs/AI_HANDOFF/SOURCE.md` before planning reads them (`source snapshot MISSING` when it cannot run). Implementation lands via `node .claude/ukit/index/land-worktree.mjs` (receipt-backed); overwriting PLAN/SPEC/LEDGER needs an `amendments/rev-<NN>/` copy (`node .claude/ukit/index/amend-guard.mjs`). All bare single `node` commands — no `cd`, no `$()`, no compounds.

## Compact Instructions
Compact giữa handoff run: giữ goal, RUN.md path + phase, task inventory + task đang làm, `Next:` step, blockers, verification evidence, commits, worktree/copy-back state, "compact không phải completion". Sau compact: đọc lại RUN.md + INDEX.md rồi chạy `Next:`.
{{codegraphSection}}
