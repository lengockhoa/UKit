# AGENTS.md — {{project.name}}

## Core UKit Rule

- Human-facing workflow should optimize for one remembered command: `ukit install`.
- After install, normal work should feel natural inside **Claude/Codex/OpenCode** (and Antigravity when installed).
- Quality first, then speed, then token discipline: do not waste reads, logs, or repeated helper output.

## Fast Task Classification

- **Trivial** — typo, label, rename nhỏ, spacing, toggle flag, obvious config change.
  - Act directly. No doc reads. No planning.
- **Simple** — 1-2 files, clear scope, existing pattern.
  - Handle directly. Pull only the smallest useful context.
- **Non-trivial / Risky** — auth, security, migration, uninstall, shared runtime, race/flaky, data-loss.
  - Read deeper, verify harder, and avoid shortcuts.

## Automatic Skill Activation (mandatory)

- End users should not need to know skill names.
- For every non-trivial task — and again after the first relevant tool calls — inspect installed project-local skills and **auto-activate the matching skill immediately**.
- Match from both prompt wording and tool/file evidence.
- Use the smallest effective set, usually 1-2 skills.
- If the prompt/tool signals point to docs work, use `.claude/skills/docs-quality/SKILL.md` when present.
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

## UKit v1.3.1 Shared Runtime

- Shared runtime state lives in `.ukit/storage/`.
- Treat `.ukit/storage/config.json` as the source of runtime toggles for compact, token pipeline, router, memory, validation, and Safe Patch behavior.
- Reuse `.ukit/storage/memory/` before asking users to restate prior decisions.
- For non-trivial work, prefer `ukit memory recall "<current task>"` before widening doc reads.
- Reusable runtime cache lives in `.ukit/storage/cache/prompt-cache.json`, `.ukit/storage/cache/compact-history.json`, and `.ukit/storage/cache/output-history.json`.
- Shared route memory lives in `.claude/ukit/skill-router-state.json`.
- If shared route state already includes compact `previous-context` or `recent-output` lines, reuse those first before rescanning memory or replaying noisy logs.
- If an older repo still has a visible `ukit/` runtime root, rerun `ukit install`; UKit should migrate the shared runtime into hidden `.ukit/` when safe.
- Maintainers can inspect runtime state with `ukit status` and `ukit memory export`, but normal teammates should still only need `ukit install`.
- If runtime files are missing/corrupt, tell maintainers to rerun `ukit install`.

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
- When the user asks “what next?”, “continue”, or “project đang ở đâu?” without a concrete target, use the `next-step` skill and show a freshness cue (fresh / possibly stale / stale / missing).
- Concrete debug/implementation/review prompts beat open-ended wording; use the concrete skill first and only use status as background.
- After meaningful work, use `update-status` to record state, verification, blockers, and next candidates; skip trivial/no-state-change tasks.
- `docs/TASKS.md` is a local AI task queue: prefer `Ready for AI` when asked to pick queued work, and clean duplicates/prune `Done Recently` safely when reading/updating it.
- Detailed task context files such as `docs/context/<slug>.md` are a future extension, not required baseline workflow.


## Small-Task Maintainer (internal)

- UKit may route low-risk internal decisions to the `ukit-small-task-maintainer` subagent using `subagents.smallTaskModel` (default `unic-lite`).
- Use it for safe/reversible UKit chores: dọn `docs/TASKS.md`, queued-task classification, fast-vs-slow/safe-vs-risky lane decisions, skill-routing/step-budget hints, agent context-budget decisions, compact/summary decisions, docs/status summarization, auto-triage, queue maintenance, and small workspace cleanup.
- Run it as a sidecar/parallel lane only; do not block, replace, or slow the user task. Do not block the main AI flow: if the small-task lane sees security, risky/shared code, release/publish, data-loss, architecture, deep-reasoning risk, weak context, or quality risk, it hands back to the main model instead of asking the end user to decide.
- This is optional internal orchestration config from `.ukit/storage/config.json`; never turn it into an end-user workflow. End users still only need `ukit install` and natural-language product work. Always preserve the CoDev priority: quality > safety > speed > token discipline. Keep Claude PreCompact/reinject and OpenCode native auto/prune compaction enabled. For Codex Desktop long sessions, `compact.codexContext.compactTarget` defaults to 150 compact handoff lines (120-150 preferred, hard max 170), decided internally by the small-task maintainer.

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
- Preserve UTF-8 BOM/no-BOM and LF/CRLF for existing multilingual/user-authored files; use UKit safe patch helpers internally when normal Edit/Write may normalize bytes.

## Team Workflow Safety

- Do not teach normal contributors `ukit doctor`, `ukit diff`, `ukit uninstall`, or `ukit index ...` unless they are explicitly debugging UKit itself.
- If the workspace needs a refresh, prefer telling them to rerun `ukit install`.
- Keep scope tight, prefer the smallest correct change set, reuse existing code, and update docs when source changes.
- For explicit implement/apply/fix work, if routed state still says `pull-indexed-context`, treat it as internal continuation, not a stopping point; continue through the bounded read into edit/verify when safe.
- If routed state shows `continuation required` or a stuck-lane rescue mode, finish the named milestone before widening reads or repeating a partial progress report.
- Never end with “done/applied/fixed” language while write/verification evidence is still missing unless there is a real blocker.

## Environment Snapshot

- Project name: {{project.name}}
- Detected packs: {{project.stack}}
- Frontend detected: {{stack.frontend}}
- Backend API detected: {{stack.backendApi}}
- PostgreSQL detected: {{stack.postgres}}
- Package manager: {{runtime.packageManager}}

## Skills

- Canonical skills live in `.claude/skills/`.
- Adapter mirrors may also exist, for example `.antigravity/skills/`.
- OpenCode reads `AGENTS.md` plus the canonical `.claude/skills/` tree, so UKit keeps the OpenCode adapter lean and avoids a duplicate `.opencode/skills/` mirror.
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
