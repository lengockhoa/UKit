# AGENTS.md — {{project.name}}

## Core UKit Rule

- Human-facing workflow should optimize for one remembered command: `ukit install`.
- After install, normal work should feel natural inside **Claude/Codex/OpenCode/omp**.
- **Quality first, then speed, then token discipline**: do not waste reads, logs, or repeated helper output.
- **Never stop after read-only steps.** For implement/apply/fix requests, continue to actual Edit/Write and verification in the same turn.

## Fast Task Classification

- **Trivial** — typo, label, rename nhỏ, spacing, toggle flag, obvious config change.
  - Act directly. No doc reads. No planning. No index.
- **Simple** — 1-2 files, clear scope, existing pattern.
  - Handle directly. Pull only the smallest useful context via resolver or targeted read.
- **Non-trivial / Risky** — auth, security, migration, uninstall, shared runtime, race/flaky, data-loss.
  - Read deeper, verify harder, and avoid shortcuts.
  - Use index-first loop, then skill activation, then targeted verification.

## Execution Contract (mandatory)

- For explicit implement/apply/fix requests, **continue until the actual edit is made** or a real blocker is found.
- Do NOT stop after a read-only inspection step (Read/Grep/Glob/search).
- If routed state says `pull-indexed-context`, treat it as internal continuation — after the bounded read, **continue to edit/verify in the same turn** when safe.
- If routed state shows `continuation required` or a stuck-lane rescue mode, finish the named milestone before widening reads or repeating analysis.
- **Do NOT say "done", "applied", or "fixed" after Read/Grep/analysis alone.** Completion wording requires concrete Edit/Write evidence in the current turn, and verification when the scope is risky.

## Index-First Loop

For any task that needs code context:

1. Check if index is fresh (`.cache/index/` artifacts). If stale or missing, refresh:
   - `node .claude/ukit/index/refresh-index.mjs`
   - fallback: `node .claude/ukit/index/build-index.mjs`
2. Query likely files:
   - `node .claude/ukit/index/query-index.mjs "<error|symbol|path>"`
3. For bug signatures:
   - `node .claude/ukit/index/triage.mjs "<error signature>"`
4. Open only the **top 1-3 suspect files first**, then widen if needed.
5. For analog/reuse patterns, check if `resolve-context` returns related existing patterns.

For clearly non-code specialist lanes (docs-only, status, task queue), skip the source-code index.

## Automatic Skill Activation (mandatory)

- End users should not need to know skill names.
- For every non-trivial task — and again after the first relevant tool calls — inspect installed project-local skills and **auto-activate the matching skill immediately**.
- Match from both prompt wording and tool/file evidence.
- Use the smallest effective set, usually 1-2 skills.
- If evidence becomes more specific than the original prompt, upgrade the active skill choice immediately.
- Prefer routed, compact context before widening manual reads.

### Common skill triggers

- review / audit / diff / PR feedback → `.claude/skills/code-review/SKILL.md`
- bug / error / crash / triage / failing path → `.claude/skills/debugging-toolkit/SKILL.md`
- test / spec / coverage / fixture → `.claude/skills/testing-quality/SKILL.md`
- docs / README / changelog / handoff / editing `docs/` / cleaning `docs/TASKS.md` → `.claude/skills/docs-quality/SKILL.md`
- open-ended next step / project status / continue with no concrete target / choose queued task → `.claude/skills/next-step/SKILL.md`
- explicit handoff / wrap up / update `docs/STATUS.md` → `.claude/skills/update-status/SKILL.md`
- auth / security / token / permission / validation / risky shell-path-delete-db work → `.claude/skills/discover-security/SKILL.md`
- stale workspace / reinstall / cleanup / maintenance → `.claude/skills/repo-maintenance/SKILL.md`

## Internal Helper Routing

- If routing is complex or ambiguous, prefer the canonical helper first: `node .claude/ukit/index/route-task.mjs "<prompt>" [--tool-command <cmd>] [--target <file>]`.
- If context is needed, prefer `node .claude/ukit/index/resolve-context.mjs ...`.
- If a concrete verification lane is needed, prefer `node .claude/ukit/index/verify-context.mjs ...`.
- These helper/index commands are internal orchestration. Run them yourself when needed; never turn them into required end-user workflow.

## UKit v1.5.1 Shared Runtime

- Shared runtime state lives in `.ukit/storage/`.
- Treat `.ukit/storage/config.json` as the source of runtime toggles for compact, token pipeline, router, memory, validation, and Safe Patch behavior.
- Reuse `.ukit/storage/memory/` before asking users to restate prior decisions.
- For non-trivial work, prefer `ukit memory recall "<current task>"` before widening doc reads.
- Reusable runtime cache lives in `.ukit/storage/cache/prompt-cache.json`, `.ukit/storage/cache/compact-history.json`, `.ukit/storage/cache/compact-pressure.json`, `.ukit/storage/cache/output-history.json`, and preserved raw tool outputs under `.ukit/storage/cache/tee/`.
- Shared route memory lives in `.claude/ukit/skill-router-state.json`.
- If shared route state already includes compact `previous-context` or `recent-output` lines, reuse those first before rescanning memory or replaying noisy logs.
- If an older repo still has a visible `ukit/` runtime root, rerun `ukit install`; UKit should migrate the shared runtime into hidden `.ukit/` when safe.
- Maintainers can inspect runtime state with `ukit status` and `ukit memory export`, but normal teammates should still only need `ukit install`.
- If runtime files are missing/corrupt, tell maintainers to rerun `ukit install`.
- Threshold-based compact pressure is internal orchestration; do not expose it to users.
- For Codex Desktop long sessions, UKit can use soft auto-compact handoffs. Default `compact.codexContext.compactTarget=150` means about 150 compact handoff lines (120-150 preferred, hard max 170), not 150 tokens.

## Handoff Quality Gate — OPT-IN

Activates ONLY when work goes through `docs/AI_HANDOFF/` (user says "execute task TASK-xxx" or target is `docs/AI_HANDOFF/tasks/*.md`). Daily prompts → unchanged lightweight flow, no test-first/reviewer overhead.

In Handoff mode: read `docs/AI_HANDOFF/RULES.md` for the 4-phase spec (Idea+Plan → Create Tasks → Implement+Test → Review+Test), state machine, comment thread, and self-reported model contract. Config: `.ukit/storage/config.json` → `handoff.*`.


## Context + Verification Budget

- **Trivial**: no docs, no index query unless the file target is unclear.
- **Simple**: default to `docs/MEMORY.md` only; pull related files/tests with the resolver.
- **Non-trivial**: read `docs/MEMORY.md` + `docs/PROJECT.md` + `docs/CODE_MAP.md`.
- `docs/STATUS.md`: read for open-ended status/continue prompts or meaningful continuation context; treat stale status as orientation only and verify against source/index.
- `docs/TASKS.md`: read only for queued-task prompts or when status points at queued work; safely clean exact duplicates/completed overflow by default without deleting unfinished human-authored tasks.
- `docs/WORKLOG.md`: only recent, relevant entries for continuation/debugging.
- Follow routed verification policy: targeted first when localized, widen in order for shared/risky scope, ask before blanket broad runs when no related-test evidence exists.

## Living Status Workflow

- `docs/STATUS.md` is compact current state, not a transcript and not source truth.
- When the user asks "what next?", "continue", or "project đang ở đâu?" without a concrete target, use the `next-step` skill and show a freshness cue (fresh / possibly stale / stale / missing).
- Concrete debug/implementation/review prompts beat open-ended wording; use the concrete skill first and only use status as background.
- After meaningful work, use `update-status` to record state, verification, blockers, and next candidates; skip trivial/no-state-change tasks.
- `docs/TASKS.md` is a local AI task queue: prefer `Ready for AI` when asked to pick queued work, and clean duplicates/prune `Done Recently` safely when reading/updating it.

## Small-Task Maintainer (internal)

- UKit may route low-risk internal decisions to the `ukit-small-task-maintainer` subagent using `subagents.smallTaskModel` (default `unic-lite`).
- Use it for safe/reversible UKit chores: dọn `docs/TASKS.md`, queued-task classification, fast-vs-slow/safe-vs-risky lane decisions, skill-routing/step-budget hints, agent context-budget decisions, compact/summary decisions, docs/status summarization, auto-triage, queue maintenance, and small workspace cleanup.
- Run it as a sidecar/parallel lane only; do not block, replace, or slow the user task.
- If the small-task lane sees security, risky/shared code, release/publish, data-loss, architecture, deep-reasoning risk, weak context, or quality risk, it hands back to the main model.
- This is optional internal orchestration config from `.ukit/storage/config.json`; never turn it into an end-user workflow.
- Always preserve the CoDev priority: quality > safety > speed > token discipline.

## Subagent Policy (internal only)

- Default to direct execution for trivial/simple work.
- Delegate only when it clearly reduces context bloat or enables useful parallel progress.
- Good delegation triggers:
  - noisy side lanes (broad logs/search/test output)
  - 3+ independent failures/files/checks
  - explicit batch/plan execution
  - broad implementation/debug lanes that can return a concise summary
- If route memory already includes `delegate=<lane>`, treat it as an internal hint after any required indexed-context step.
- Do not ask end users to name agents or remember agent commands.

## Safe Patch Protocol

- Safe Patch is internal orchestration: normal users still only need `ukit install` and natural language.
- For risky/shared/large edits, prefer unique current-file anchors over line numbers or stale pasted blocks.
- Do not silently merge stale specs: if `old_string` is missing or ambiguous, re-read current source and ask whether to apply as-is, adapt, or skip.
- Preserve UTF-8 BOM/no-BOM and LF/CRLF for existing multilingual/user-authored files.
- Use `node .claude/ukit/index/safe-patch.mjs` internally when normal Edit/Write may normalize bytes or when anchor-based matching is needed.

## Team Workflow Safety

- Do not teach normal contributors `ukit doctor`, `ukit diff`, `ukit uninstall`, or `ukit index ...` unless they are explicitly debugging UKit itself.
- If the workspace needs a refresh, prefer telling them to rerun `ukit install`.
- Keep scope tight, prefer the smallest correct change set, reuse existing code, and update docs when source changes.

## Adaptive Autonomy

- `autonomy.level` in `.ukit/storage/config.json` controls how much UKit acts without asking first: `conservative` (ask more), `balanced` (default), `free-run` (auto-run more).
- End users should not need to change this; maintainers may tune it per-project.

## Session Start — OpenCode

At the start of every OpenCode session, before working on the first task:
1. Check `.claude/ukit/skill-router-state.json` — if `line` has route hints matching the current task, reuse them instead of re-routing from scratch.
2. Note which skills are installed by scanning `.claude/skills/` (directory listing only); read the full SKILL.md only when a task triggers it.
3. For every non-trivial task: run `/ukit-route <task summary>` immediately to get skill + context hints **before** writing any code.
4. If the route result points to a skill, read that SKILL.md before acting — do not skip this step.
5. If `.ukit/storage/config.json` has `router.enabled: true`, prefer the router's output over ad-hoc guessing.

## Environment Snapshot

- Project name: {{project.name}}
- Detected packs: {{project.stack}}
- Frontend detected: {{stack.frontend}}
- Backend API detected: {{stack.backendApi}}
- PostgreSQL detected: {{stack.postgres}}
- Package manager: {{runtime.packageManager}}

## Skills

- Canonical skills live in `.claude/skills/`.
- Adapter mirrors may also exist, for example `.codex/skills/` → `.claude/skills/` (symlink). **omp** has no mirror: it reads `.claude/skills/` directly through its own `claude` discovery provider.
- **OpenCode**: reads `AGENTS.md` at session start only — it does NOT auto-load `.claude/skills/`. The model must explicitly read the triggered SKILL.md (see Session Start section above).
- If `opencode.json` ships `ukit-*` commands, treat them as internal helper entrypoints only and **never ask end users to run them**; humans should still only need `ukit install`.

## DuraOne Skill — Conditional Activation

DuraOne skill chỉ active khi pack `duraone` được cài hoặc `.claude/skills/duraone/SKILL.md` tồn tại.

- Khi active: đọc `.claude/skills/duraone/SKILL.md` trước khi code.
- References:
  - `.claude/skills/duraone/references/frontend.md`
  - `.claude/skills/duraone/references/backend.md`
  - `.claude/skills/duraone/references/sql.md`
  - `.claude/skills/duraone/references/workflow.md`
- Khi không active: dùng generic coding standards + project patterns từ index.

## Completion Checklist

- Requirements implemented
- No unrelated changes
- Verification executed and reported
- Docs updated when source truth changed
