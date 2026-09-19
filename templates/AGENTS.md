# AGENTS.md — {{project.name}}
<!-- generated: templates/instructions/ — edit sources, then yarn docs:render -->

## Core Rule
<!-- RULES: CORE-01 CORE-02 -->

- Human-facing UKit workflow should collapse to one remembered command: `ukit install`.
- After install, default to natural-language work inside **Claude Code / Codex / OpenCode / omp**.
- **Quality first, then speed, then token discipline.**
- **Never stop after read-only steps.** For implement/apply/fix requests, continue to actual Edit/Write and verification in the same turn.

## Fast Classification

<!-- RULE: CLS-01 -->
- **Trivial** — typo, label, small rename, spacing, toggle flag, obvious config change.
  - Act directly. No doc reads. No planning. No index. No agents.
<!-- RULE: CLS-02 -->
- **Simple** — 1-2 files, clear scope, existing pattern.
  - Handle directly. Pull only the smallest useful context via resolver or targeted read.
<!-- RULE: CLS-03 -->
- **Non-trivial / Risky** — auth, security, migration, uninstall, shared runtime, race/flaky, data-loss.
  - Read deeper, verify harder, and avoid shortcuts.
  - Use index-first loop, then skill activation, then targeted verification.

## Execution Contract (mandatory)

<!-- RULE: EXEC-01 -->
- For explicit implement/apply/fix requests, **continue until the actual edit is made** or a real blocker is found.
- Do NOT stop after a read-only inspection step (Read/Grep/Glob/search).
<!-- RULE: EXEC-03 -->
- If routed state says `pull-indexed-context`, treat it as internal continuation — after the bounded read, **continue to edit/verify in the same turn** when safe.
- If routed state shows `continuation required` or a stuck-lane rescue mode, finish the named milestone before widening reads or repeating analysis.
<!-- RULE: EXEC-02 -->
- **Do NOT say "done", "applied", or "fixed" after Read/Grep/analysis alone.** Completion wording requires concrete Edit/Write evidence in the current turn, and verification when the scope is risky.
<!-- RULE: EXEC-04 -->
- **Every stop says why — no silent idle.** When a turn ends because only the user can act (login, approval, protected-file edit), open the reply with one line naming the exact action: `WAITING ON YOU: <command/action>`, and schedule a one-shot wakeup (~20-30 min) when the harness provides one so the session re-checks and auto-continues once the user has acted. An ended turn cannot observe external/auth changes by itself, so without that line (and the wakeup) the idle session looks identical to a stall. Any error — failed command, hook, test, publish — is reported verbatim in the same turn, never silently retried past the user.

## Long-Run Continuity
<!-- RULES: LONG-01 LONG-02 -->

Mirrors what UKit hooks inject at runtime on Claude Code and omp; on harnesses without hooks (Codex, OpenCode) this section is the only carrier — keep it in sync with `.claude/hooks/context-window-guard.sh`.

- Near token-cap: **LAND one thing** — finish the smallest in-flight item end-to-end (edit + verify, ≤3 tool calls) and report it done. **DEFER the rest** — one line per remaining step into `docs/STATUS.md`, or split into bounded `docs/AI_HANDOFF/` tasks. **DELEGATE** broad work (searches, big reads, multi-file edits) to subagents whose tool output lives in their own windows. Only then compact.
- After any compact or handoff: do not reread pre-compact context — continue from the persisted disk state, delegate broad work, keep replies short. If the first turn after a compact still sits at ≥60% of the cap, stop rereading immediately and recover by delegating or starting a fresh session from the disk state; do not burn the window again.
- A run ends only on completion evidence, a genuine blocker, or a user-only action — and per the Execution Contract above, every such stop names its reason in the final reply.

## Index-First Loop

For any task that needs code context:

<!-- RULE: IDX-01 -->
1. Check if index is fresh (`.cache/index/` artifacts). If stale or missing, refresh:
   - `node .claude/ukit/index/refresh-index.mjs`
   - fallback: `node .claude/ukit/index/build-index.mjs`
2. Query likely files:
   - `node .claude/ukit/index/query-index.mjs "<error|symbol|path>"`
3. For bug signatures:
   - `node .claude/ukit/index/triage.mjs "<error signature>"`
<!-- RULE: IDX-02 -->
4. Open only the **top 1-3 suspect files first**, then widen if needed.
   `query-index` and `resolve-context` print an `outline:` block (`line: signature`) for the
   top suspects. Use it to jump straight to the relevant region with
   `Read(file, offset=<line>)` instead of reading the whole file.
<!-- RULE: IDX-03 -->
   The outline locates code; it does not describe behaviour. **Any code you are about to
   change must still be read.**
5. For analog/reuse patterns, check if `resolve-context` returns related existing patterns.

For clearly non-code specialist lanes (docs-only, status, task queue), skip the source-code index.

## Automatic Skill Activation (mandatory)

- End users should not need to know skill names.
<!-- RULE: SKILL-01 -->
- On every non-trivial task — and again after the first relevant tool calls — inspect installed project-local skills and **auto-activate the matching skill immediately**.
- Match from both prompt wording and tool/file evidence.
<!-- RULE: SKILL-02 -->
- Use the smallest effective set, usually 1-2 skills.
<!-- RULE: SKILL-03 -->
- If evidence becomes more specific than the original prompt, upgrade the active skill choice immediately.
- If docs work is detected, read `.claude/skills/docs-quality/SKILL.md` when present.
- Prefer routed context and routed verification over ad-hoc broad reading.
- Reuse `.claude/ukit/skill-router-state.json` when it already carries compact route memory.
- If shared route state already includes `previous-context` or `recent-output`, reuse those first.

### Common skill triggers

- review / audit / diff / PR feedback → `.claude/skills/code-review/SKILL.md`
- bug / error / crash / triage / failing path → `.claude/skills/debugging-toolkit/SKILL.md`
- test / spec / coverage / fixture → `.claude/skills/testing-quality/SKILL.md`
- docs / README / changelog / handoff / editing `docs/` / cleaning `docs/TASKS.md` → `.claude/skills/docs-quality/SKILL.md`
- open-ended next step / project status / continue with no concrete target / choose queued task → `.claude/skills/next-step/SKILL.md`
- explicit handoff / wrap up / update `docs/STATUS.md` → `.claude/skills/update-status/SKILL.md`
- auth / security / token / permission / validation / risky shell-path-delete-db work → `.claude/skills/discover-security/SKILL.md`
- stale workspace / reinstall / cleanup / maintenance → `.claude/skills/repo-maintenance/SKILL.md`

## Internal Helper Policy

<!-- RULE: HELP-01 -->
- Prefer `node .claude/ukit/index/route-task.mjs "<prompt>" [--tool-command <cmd>] [--target <file>]` when routing is complex or ambiguous.
- Prefer `node .claude/ukit/index/resolve-context.mjs ...` for indexed related-file context.
- Prefer `node .claude/ukit/index/verify-context.mjs ...` for concrete verification lanes.
<!-- RULE: HELP-02 -->
- **Do not ask normal contributors to run internal helper commands**; run them yourself or tell them to rerun `ukit install`.
- Do not ask normal contributors to memorize `ukit doctor`, `ukit diff`, `ukit uninstall`, or `ukit index ...` unless they explicitly need maintainer/debug help.
<!-- RULE: FALLBACK-01 -->
- If the workspace needs a refresh, prefer telling them to rerun `ukit install`.

## Skill Quality (maintainer-only)

- When editing a template skill/agent under `templates/.claude/`, read `.claude/skills/skill-quality/SKILL.md` before shipping the change.

## UKit v{{ukit.version}} Shared Runtime

- Shared runtime state lives in `.ukit/storage/`.
- Treat `.ukit/storage/config.json` as the source of runtime toggles for compact, token pipeline, router, memory, validation, and Safe Patch behavior.
- Reuse `.ukit/storage/memory/` before asking users to restate decisions.
- For non-trivial work, prefer `ukit memory recall "<current task>"` before widening doc reads.
- Reusable cache/compact/output state lives in `.ukit/storage/cache/prompt-cache.json`, `.ukit/storage/cache/compact-history.json`, `.ukit/storage/cache/compact-pressure.json`, `.ukit/storage/cache/output-history.json`, and preserved raw tool outputs under `.ukit/storage/cache/tee/`.
- Shared route memory lives in `.claude/ukit/skill-router-state.json`.
- If shared route state already includes compact `previous-context` or `recent-output`, reuse those first.
- If an older repo still has a visible `ukit/` runtime root, rerun `ukit install`; UKit should migrate the shared runtime into hidden `.ukit/` when safe.
- Maintainers can inspect runtime state with `ukit status` and `ukit memory export`, but normal teammates should still only need `ukit install`.
- If runtime files are missing or corrupt, tell maintainers to rerun `ukit install`.
- Threshold-based compact pressure is internal orchestration; do not expose it to users.
- For Codex Desktop long sessions, UKit can use soft auto-compact handoffs. Default `compact.codexContext.compactTarget=150` means about 150 compact handoff lines (120-150 preferred, hard max 170), not 150 tokens.

## Prompt Caching
<!-- RULES: CTX-01 CTX-02 CTX-03 CTX-04 CTX-05 CTX-06 CTX-07 CTX-08 CTX-09 CTX-10 -->

- Deterministic, stable context lets a provider reuse a prompt prefix — and it is worth doing even when no caching is guaranteed.
- Full ruleset: `docs/PROMPT_CACHING.md` (read on demand; it is not loaded into every session).
- CTX-01 deterministic segment bytes · CTX-02 keep roles and order · CTX-03 keep tool IDs and continuation state · CTX-04 no clock/random IDs in static blocks · CTX-05 compaction starts a new epoch · CTX-06 never change data to match a cache · CTX-07 no unconfirmed cache fields · CTX-08 tool-result reuse needs valid freshness · CTX-09 missing usage is unknown, not zero · CTX-10 never cut a required check to reduce calls.
- Never sort messages, trim meaningful whitespace, rewrite reasoning fields, or move a user request into system context.
- Upstream vendor docs are reference only — never a guarantee about the route you actually use.

## Safe Patch Protocol

- Safe Patch is internal orchestration: normal users still only need `ukit install` and natural language.
<!-- RULE: SAFE-02 -->
- For risky/shared/large edits, prefer unique current-file anchors over line numbers or stale pasted blocks.
<!-- RULE: SAFE-03 -->
- Do not silently merge stale specs: if `old_string` is missing or ambiguous, re-read current source and ask whether to apply as-is, adapt, or skip.
<!-- RULE: SAFE-01 -->
- Preserve UTF-8 BOM/no-BOM and LF/CRLF for existing multilingual/user-authored files.
- Use `node .claude/ukit/index/safe-patch.mjs` internally when normal Edit/Write may normalize bytes or when anchor-based matching is needed.

## Handoff Quality Gate — OPT-IN
<!-- RULE: HAND-01 -->

CHỈ kích hoạt khi task đi qua `docs/AI_HANDOFF/` (user nói "execute task TASK-xxx" hoặc target là `docs/AI_HANDOFF/tasks/*.md`). Daily prompt → KHÔNG đụng, flow cũ giữ nguyên.

Khi Handoff mode: đọc `docs/AI_HANDOFF/RULES.md` để biết 4 phase (Idea+Plan → Create Tasks → Implement+Test → Review+Test) + state machine + comment thread + self-report model. Config: `.ukit/storage/config.json` → `handoff.*`.

## Context + Verification Budget
<!-- RULE: BUDGET-01 -->

- **Trivial**: no docs, and no index query unless the file target is unclear.
- **Simple**: `docs/MEMORY.md` only, plus resolver-selected files/tests.
- **Non-trivial**: `docs/MEMORY.md` + `docs/PROJECT.md` + `docs/CODE_MAP.md`.
<!-- RULE: BUDGET-02 -->
- `docs/STATUS.md`: use for open-ended status/continue prompts or meaningful continuation context; stale status is orientation only.
- `docs/TASKS.md`: use only for queued-task prompts or when status points at queued work; safely clean exact duplicates/completed overflow by default without deleting unfinished human-authored tasks.
<!-- RULE: BUDGET-03 -->
- `docs/WORKLOG.md`: only recent relevant entries. Follow the Budget Rules at the top of the file; archive oldest entries to `docs/WORKLOG_ARCHIVE.md` when over limits.
- Follow routed verification policy: targeted first, widen only when risk/shared scope justifies it, ask before blanket broad runs.

## Living Status Workflow
<!-- RULE: STATUS-01 -->

- `docs/STATUS.md` captures compact current state, active work, debug threads, blockers, verification, and next candidates.
- It is not source truth and must not replace source/index-first investigation.
- For "what next?" / "continue" prompts without a concrete target, use `next-step` and show a freshness cue before relying on the status file.
- For concrete debug/implementation/review prompts, keep the concrete workflow primary even if the user asks for an approach or next step.
- After meaningful work, use `update-status`; skip trivial/no-state-change tasks and avoid transcript-style noise.
- `docs/TASKS.md` is a local AI task queue: prefer `Ready for AI` when asked to pick queued work, and clean duplicates/prune `Done Recently` safely when reading/updating it.

## Small-Task Maintainer (internal)
<!-- RULE: SUBAG-02 -->

- UKit may route low-risk internal decisions to the `ukit-small-task-maintainer` subagent using `subagents.smallTaskModel` (default `unic-lite`).
- Use it for safe/reversible UKit chores: dọn `docs/TASKS.md`, queued-task classification, fast-vs-slow/safe-vs-risky lane decisions, skill-routing/step-budget hints, agent context-budget decisions, compact/summary decisions, docs/status summarization, auto-triage, queue maintenance, and small workspace cleanup.
- Run it as a sidecar/parallel lane only; do not block, replace, or slow the user task.
- If the small-task lane sees security, risky/shared code, release/publish, data-loss, architecture, deep-reasoning risk, weak context, or quality risk, it hands back to the main model.
- This is optional internal orchestration config from `.ukit/storage/config.json`; never turn it into an end-user workflow.
- Always preserve the CoDev priority: quality > safety > speed > token discipline.

## Post-Edit Sidecar Review (internal)

- If routed state's `routeSummary.line` includes a `review=code-reviewer(diff)` segment, a `local-build` or `shared-edit` task qualifies for a non-blocking second opinion — this exists because the daily-flow executor model can miss edge cases.
- Only launch it once write evidence AND verification evidence already exist for the task (never before; never as a substitute for either).
- Launch the `code-reviewer` agent (see the harness table under 3-Tier Model Routing) with `REVIEW_TARGET_TYPE=diff`, in the background, on the `smart` tier per `subagents.diffReviewModel`. Do not wait for it — continue and report the task as done using the normal completion rules.
- Its findings are advisory only: never re-open, block, or delay the already-reported completion on their account. Surface them to the user as a follow-up note if/when they arrive.
- This is internal orchestration — end users never invoke it directly; `ukit install` plus natural language remains the whole surface. No new commands.

## Selective Subagent Policy (internal only)
<!-- RULE: SUBAG-01 -->

- Keep direct execution as the default for trivial/simple work.
- Delegate only when it meaningfully shrinks context or enables useful parallel progress.
- Good delegation triggers:
  - noisy side lanes (broad logs/search/test output)
  - 3+ independent failures/files/checks
  - explicit batch/plan execution
  - broad implementation/debug lanes that can return a concise summary
- If route memory includes `delegate=<lane>`, treat it as an internal hint after any required indexed-context step.
- Do not ask end users to name agents or remember agent commands.

## Adaptive Autonomy
<!-- RULE: AUTO-01 -->

- `autonomy.level` in `.ukit/storage/config.json` controls how much UKit acts without asking first: `conservative` (ask more), `balanced` (default), `free-run` (auto-run more), `vibecode` (run one prompt to a finished result; the completion gate stops only on completion evidence, a genuine blocker, or a dangerous-command decision).
- End users should not need to change this; maintainers may tune it per-project.

## 3-Tier Model Routing

**Internal orchestration only — end users still just use natural language. No new commands.**

UKit routes tasks to one of three model tiers based on task complexity:

| Tier | Generic alias | Claude model | Typical tasks |
|------|--------------|--------------|---------------|
| lite | `unic-lite` | claude-haiku | Reads, git queries, bash summaries, small doc edits |
| code | `unic-code` | claude-sonnet | Normal coding, local fixes, shared edits, builds, debugging, impact mapping |
| smart | `unic-smart` | claude-opus | Release review/audit, and escalated deep reasoning after repeated failure |

### Contract-to-tier mapping

| Contract | Tier |
|----------|------|
| `tiny-fix` | lite |
| `local-fix`, `local-build`, `shared-edit`, `find-cause`, `map-impact` | code |
| `review-release` | smart |

<!-- RULE: TIER-01 -->
### How a tier is actually bound

The main session model never changes mid-turn. A tier only takes effect when work is handed to
an agent whose own definition binds that model:

| Harness | Agent definitions | How to launch one |
|---------|-------------------|-------------------|
| Claude Code | `.claude/agents/*.md` (`model:` frontmatter) | Agent tool, `subagent_type: "<name>"` |
| omp | `.omp/agents/*.md` (`model: "@lite"` / `"@code"` / `"@smart"` / `"@vision"`, resolved through `modelRoles` in `.omp/config.yml`) | task-agent `<name>` |

When a task's contract maps to a tier other than the current session model, hand it to the
matching agent instead of doing it inline. Doing everything inline is exactly what makes UKit
behave as if it only had one model — the tier table above has no effect on its own.

### Escalation rule

<!-- RULE: TIER-02 -->
When the same file or symbol fails `debugLoopThreshold` (default: 2) times in one session, UKit routes the next attempt one tier higher (capped at `smart`). Config: `orchestration.escalation` in `.ukit/storage/config.json`.

This is internal orchestration — end users do not need to know about tiers, thresholds, or escalation. The AI handles routing transparently.

### Vision lane (capability, not a cost tier)

`unic-vision` is a **capability lane**, not a fourth cost tier — it is orthogonal to lite/code/smart above and never appears as a row in the tier table. Whether a mapping can read images is a capability fact, not a provider fact: a mapping that has not **verified** native vision must never guess at image contents — choose native-first when verified, otherwise route to the specialist.

- **Gateway detection**: UNIC routing for a Claude Code session is decided ONLY by what changes Claude Code's own outbound endpoint — `ANTHROPIC_BASE_URL` (env var, or the `env.ANTHROPIC_BASE_URL` key in project/home `.claude/settings.json`) containing `unicjsc.com`. Other tools' configs — Codex `config.toml`, Kilo `secrets.json`, or an `OPENAI_BASE_URL` env var — describe a different tool's endpoint entirely and never decide this session's routing.
- **Advisory routing (no hard block)**: when an image reaches the prompt, the vision router reminds the session to have `ukit-vision-analyst` analyse it before relying on its contents. Edits are **never blocked** — correctness relies on the model routing images to the analyst instead of guessing.
- This is internal orchestration — end users never invoke a vision command directly; `ukit install` plus natural language remains the whole surface. No new commands.

## Session Start — OpenCode

<!-- RULE: HOST-OC-01 -->
At the start of every OpenCode session, before working on the first task:
1. Check `.claude/ukit/skill-router-state.json` — if `line` has route hints matching the current task, reuse them instead of re-routing from scratch.
2. Note which skills are installed by scanning `.claude/skills/` (directory listing only); read the full SKILL.md only when a task triggers it.
3. For every non-trivial task: run `/ukit-route <task summary>` immediately to get skill + context hints **before** writing any code.
4. If the route result points to a skill, read that SKILL.md before acting — do not skip this step.
5. If `.ukit/storage/config.json` has `router.enabled: true`, prefer the router output over ad-hoc guessing.

## Project Owner Instructions — Codex and OpenCode

When running in Codex or OpenCode, read and follow the root
`PROJECT_IMPORTANT.md` before doing project work. It is the canonical
project-owner instruction source. Do not copy its contents into this file.
If it is missing or unreadable, state that limitation and continue with the
remaining project instructions.
<!-- RULES: OWN-01 HOST-OWN-01 -->

## Skills

- Canonical skills live in `.claude/skills/`.
- Adapter mirrors may also exist, for example `.codex/skills/` → `.claude/skills/` (symlink). **omp** has no mirror: it reads `.claude/skills/` directly through its own `claude` discovery provider.
- **OpenCode**: reads `AGENTS.md` at session start only — it does NOT auto-load `.claude/skills/`. The model must explicitly read the triggered SKILL.md.
- If `opencode.json` ships `ukit-*` commands, treat them as internal helper entrypoints only and **never ask end users to run them**; humans should still only need `ukit install`.

## Project Snapshot

- Project: {{project.name}} | Root: {{project.root}}
- Packs: {{project.stack}} | Frontend: {{stack.frontend}} | Backend API: {{stack.backendApi}} | PostgreSQL: {{stack.postgres}}
- Package manager: {{runtime.packageManager}} | OS: {{runtime.os}} | Node: {{runtime.nodeVersion}} | Provider: {{providers.unic}}

## Working Rules

- Keep scope tight, prefer the smallest correct change set, and reuse existing code.
- For explicit implement/apply/fix requests, keep working until the actual edit is made or a real blocker is found; do not stop after a read-only inspection step.
- If routed state still says `pull-indexed-context`, treat it as an internal continuation step, not a stopping point.
- If routed state shows `continuation required` or a stuck-lane rescue mode, finish the named milestone before widening reads or rephrasing the same partial status.
- Never claim "done", "applied", or "fixed" after Read/Grep/analysis alone. Completion language requires concrete Edit/Write evidence in the current turn, plus verification when the change is risky.
- Update `docs/WORKLOG.md` after significant work.
- If source contradicts docs, update docs immediately.
- Use `{{runtime.packageManager}}`.

## DuraOne Skill — Conditional Activation
<!-- RULE: DURA-01 -->

DuraOne skill chỉ active khi pack `duraone` được cài hoặc `.claude/skills/duraone/SKILL.md` tồn tại.

- Khi active: luôn đọc `.claude/skills/duraone/SKILL.md` trước khi code.
- References:
  - `.claude/skills/duraone/references/frontend.md`
  - `.claude/skills/duraone/references/backend.md`
  - `.claude/skills/duraone/references/sql.md`
  - `.claude/skills/duraone/references/workflow.md`
- Khi không active: dùng generic coding standards + project-specific patterns từ index.

## Completion Checklist

- Requirements implemented
- No unrelated changes
- Verification executed and reported
- Docs updated when source truth changed


## Handoff Fullstack Rules
<!-- RULE: HAND-02 -->

- `docs/AI_HANDOFF/RUN.md` là run cursor có thẩm quyền; `Phase:` ≠ `done`/`blocked` nghĩa là run còn sống — Stop gate sẽ từ chối stop và trả về `Next:` step.
- Recap/checkpoint không bao giờ là completion — chỉ `HANDOFF FULLSTACK COMPLETE` (sau khi `Phase: done`) hoặc `HANDOFF FULLSTACK BLOCKED` (sau khi `Phase: blocked`) mới kết thúc run.
- Resume tự động mọi task chưa xong: current, legacy, pending, interrupted, recovery (`-R<n>` thay `cancelled_superseded`), và task mới được giao.
- Handoff-create phải viết `docs/AI_HANDOFF/SPEC.md` chi tiết trước khi tạo task; task nào cũng mang `Spec references`.
- Kết thúc cycle: docs sync → archive `docs/AI_HANDOFF/archive/cycle-NN/` → `Phase: done` → Final Report có marker.
- `handoff-clear` bắt buộc đóng RUN.md (`Phase: done` hoặc xóa) — cursor sống sẽ giữ Stop gate chặn session sau.

## Compact Instructions

Khi compact giữa một handoff run: giữ lại goal, RUN.md path + phase hiện tại, task inventory, task đang làm, `Next:` step, blockers, verification evidence, commits, worktree/copy-back state, và quy tắc "compact không phải completion". Sau compact: đọc lại RUN.md + INDEX.md rồi chạy tiếp `Next:` ngay.
{{codegraphSection}}
