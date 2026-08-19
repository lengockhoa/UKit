# CLAUDE.md — {{project.name}}

## Core Rule

- Human-facing UKit workflow should collapse to one remembered command: `ukit install`.
- After install, default to natural-language work inside Claude/Codex.
- **Quality first, then speed, then token discipline.**
- **Never stop after read-only steps.** For implement/apply/fix requests, continue to actual Edit/Write and verification in the same turn.

## Fast Classification

- **Trivial**: act directly, no doc reads, no agents.
- **Simple**: keep scope tight; use the smallest useful context.
- **Non-trivial / Risky**: read deeper, verify harder, and avoid shortcuts.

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

For clearly non-code specialist lanes (docs-only, status, task queue), skip the source-code index.

## Automatic Skill Activation (mandatory)

- End users should not need to know skill names.
- On every non-trivial task — and again after the first relevant tool calls — inspect installed project-local skills and **auto-activate the matching skill immediately**.
- Match from prompt signals plus tool/file evidence.
- Use the smallest useful set.
- If docs work is detected, read `.claude/skills/docs-quality/SKILL.md` when present.
- Prefer routed context and routed verification over ad-hoc broad reading.
- Reuse `.claude/ukit/skill-router-state.json` when it already carries compact route memory.
- If shared route state already includes `previous-context` or `recent-output`, reuse those first.

### Common skill triggers

- review / audit / diff → `.claude/skills/code-review/SKILL.md`
- bug / error / crash / triage → `.claude/skills/debugging-toolkit/SKILL.md`
- test / spec / coverage → `.claude/skills/testing-quality/SKILL.md`
- docs / README / changelog / handoff / editing `docs/` / cleaning `docs/TASKS.md` → `.claude/skills/docs-quality/SKILL.md`
- open-ended next step / project status / continue with no concrete target / choose queued task → `.claude/skills/next-step/SKILL.md`
- explicit handoff / wrap up / update `docs/STATUS.md` → `.claude/skills/update-status/SKILL.md`
- auth / security / token / permission / validation → `.claude/skills/discover-security/SKILL.md`
- stale workspace / reinstall / cleanup → `.claude/skills/repo-maintenance/SKILL.md`

## Internal Helper Policy

- Prefer `node .claude/ukit/index/route-task.mjs ...` when routing is complex.
- Prefer `node .claude/ukit/index/resolve-context.mjs ...` for indexed related-file context.
- Prefer `node .claude/ukit/index/verify-context.mjs ...` for concrete verification lanes.
- **Do not ask normal contributors to run internal helper commands**; run them yourself or tell them to rerun `ukit install`.
- Do not ask normal contributors to memorize `ukit doctor`, `ukit diff`, `ukit uninstall`, or `ukit index ...` unless they explicitly need maintainer/debug help.

## Skill Quality (maintainer-only)

- When editing a template skill/agent under `templates/.claude/`, read `.claude/skills/skill-quality/SKILL.md` before shipping the change.

## UKit v{{ukit.version}} Shared Runtime

- Shared runtime state lives in `.ukit/storage/`.
- Treat `.ukit/storage/config.json` as the source of runtime toggles for compact, token pipeline, router, memory, validation, and Safe Patch behavior.
- Reuse `.ukit/storage/memory/` before asking users to restate decisions.
- For non-trivial work, prefer `ukit memory recall "<current task>"` before widening doc reads.
- Reusable cache/compact/output state lives in `.ukit/storage/cache/prompt-cache.json`, `.ukit/storage/cache/compact-history.json`, `.ukit/storage/cache/compact-pressure.json`, and `.ukit/storage/cache/output-history.json`.
- Shared route memory lives in `.claude/ukit/skill-router-state.json`.
- If shared route state already includes compact `previous-context` or `recent-output`, reuse those first.
- If an older repo still has a visible `ukit/` runtime root, rerun `ukit install`; UKit should migrate the shared runtime into hidden `.ukit/` when safe.
- Maintainers can inspect runtime state with `ukit status` and `ukit memory export`.
- If runtime files are missing or corrupt, tell maintainers to rerun `ukit install`.
- Threshold-based compact pressure is internal orchestration; do not expose it to users.
- For Codex Desktop long sessions, UKit can use soft auto-compact handoffs. Default `compact.codexContext.compactTarget=150` means about 150 compact handoff lines (120-150 preferred, hard max 170), not 150 tokens.

## Safe Patch Protocol

- Safe Patch is internal orchestration: normal users still only need `ukit install` and natural language.
- For risky/shared/large edits, prefer unique current-file anchors over line numbers or stale pasted blocks.
- Do not silently merge stale specs: if `old_string` is missing or ambiguous, re-read current source and ask whether to apply as-is, adapt, or skip.
- Preserve UTF-8 BOM/no-BOM and LF/CRLF for existing multilingual/user-authored files.
- Use `node .claude/ukit/index/safe-patch.mjs` internally when normal Edit/Write may normalize bytes or when anchor-based matching is needed.

## Handoff Quality Gate — OPT-IN

CHỈ kích hoạt khi task đi qua `docs/AI_HANDOFF/` (user nói "execute task TASK-xxx" hoặc target là `docs/AI_HANDOFF/tasks/*.md`). Daily prompt → KHÔNG đụng, flow cũ giữ nguyên.

Khi Handoff mode: đọc `docs/AI_HANDOFF/RULES.md` để biết 4 phase (Idea+Plan → Create Tasks → Implement+Test → Review+Test) + state machine + comment thread + self-report model. Config: `.ukit/storage/config.json` → `handoff.*`.


## Context + Verification Budget

- **Trivial**: no docs.
- **Simple**: `docs/MEMORY.md` only, plus resolver-selected files/tests.
- **Non-trivial**: `docs/MEMORY.md` + `docs/PROJECT.md` + `docs/CODE_MAP.md`.
- `docs/STATUS.md`: use for open-ended status/continue prompts or meaningful continuation context; stale status is orientation only.
- `docs/TASKS.md`: use only for queued-task prompts or when status points at queued work; safely clean exact duplicates/completed overflow by default without deleting unfinished human-authored tasks.
- `docs/WORKLOG.md`: only recent relevant entries. Follow the Budget Rules at the top of the file; archive oldest entries to `docs/WORKLOG_ARCHIVE.md` when over limits.
- Follow routed verification policy: targeted first, widen only when risk/shared scope justifies it, ask before blanket broad runs.

## Living Status Workflow

- `docs/STATUS.md` captures compact current state, active work, debug threads, blockers, verification, and next candidates.
- It is not source truth and must not replace source/index-first investigation.
- For "what next?" / "continue" prompts without a concrete target, use `next-step` and show a freshness cue before relying on the status file.
- For concrete debug/implementation/review prompts, keep the concrete workflow primary even if the user asks for an approach or next step.
- After meaningful work, use `update-status`; skip trivial/no-state-change tasks and avoid transcript-style noise.
- `docs/TASKS.md` is a local AI task queue: prefer `Ready for AI` when asked to pick queued work, and clean duplicates/prune `Done Recently` safely when reading/updating it.

## Small-Task Maintainer (internal)

- UKit may route low-risk internal decisions to the `ukit-small-task-maintainer` subagent using `subagents.smallTaskModel` (default `unic-lite`).
- Use it for safe/reversible UKit chores: dọn `docs/TASKS.md`, queued-task classification, fast-vs-slow/safe-vs-risky lane decisions, skill-routing/step-budget hints, agent context-budget decisions, compact/summary decisions, docs/status summarization, auto-triage, queue maintenance, and small workspace cleanup.
- Run it as a sidecar/parallel lane only; do not block, replace, or slow the user task.
- If the small-task lane sees security, risky/shared code, release/publish, data-loss, architecture, deep-reasoning risk, weak context, or quality risk, it hands back to the main model.
- This is optional internal orchestration config from `.ukit/storage/config.json`; never turn it into an end-user workflow.
- Always preserve the CoDev priority: quality > safety > speed > token discipline.

## Post-Edit Sidecar Review (internal)

- If routed state's `routeSummary.line` includes a `review=code-reviewer(diff)` segment, a `local-build` or `shared-edit` task qualifies for a non-blocking second opinion — this exists because the daily-flow executor model can miss edge cases.
- Only launch it once write evidence AND verification evidence already exist for the task (never before; never as a substitute for either).
- Launch the `code-reviewer` agent via the Agent tool with `REVIEW_TARGET_TYPE=diff` and `run_in_background: true` (model `unic-smart` per `subagents.diffReviewModel`). Do not wait for it — continue and report the task as done using the normal completion rules.
- Its findings are advisory only: never re-open, block, or delay the already-reported completion on their account. Surface them to the user as a follow-up note if/when they arrive.
- This is internal orchestration — end users never invoke it directly; `ukit install` plus natural language remains the whole surface. No new commands.

## Selective Subagent Policy (internal only)

- Keep direct execution as the default for trivial/simple work.
- Delegate only when it meaningfully shrinks context or enables useful parallel progress.
- Good delegation triggers: noisy research/log lanes, 3+ independent failures, explicit batch execution, or a broad debug/implementation lane with a clean handoff.
- If route memory includes `delegate=<lane>`, treat it as an internal hint after any required indexed-context step.

## Adaptive Autonomy

- `autonomy.level` in `.ukit/storage/config.json` controls how much UKit acts without asking first: `conservative` (ask more), `balanced` (default), `free-run` (auto-run more).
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

### Escalation rule

When the same file or symbol fails `debugLoopThreshold` (default: 2) times in one session, UKit routes the next attempt one tier higher (capped at `smart`). Config: `orchestration.escalation` in `.ukit/storage/config.json`.

This is internal orchestration — end users do not need to know about tiers, thresholds, or escalation. The AI handles routing transparently.

### Vision lane (capability, not a cost tier)

`unic-vision` is a **capability lane**, not a fourth cost tier — it is orthogonal to lite/code/smart above and never appears as a row in the tier table. `unic-code` and `unic-smart` cannot read images on the UNIC gateway; they must never guess at image contents.

- **Gateway detection**: UNIC routing for a Claude Code session is decided ONLY by what changes Claude Code's own outbound endpoint — `ANTHROPIC_BASE_URL` (env var, or the `env.ANTHROPIC_BASE_URL` key in project/home `.claude/settings.json`) containing `unicjsc.com`. Other tools' configs — Codex `config.toml`, Kilo `secrets.json`, or an `OPENAI_BASE_URL` env var — describe a different tool's endpoint entirely and never decide this session's routing.
- **Enforcement**: every image (pasted, local file path, or URL) must be analysed by the `ukit-vision-analyst` agent running on `unic-vision` before any related edit happens. `Edit`/`Write` are **hard-blocked** until an analysis receipt exists for every pending image; `Read`/`Grep`/`Glob`/`Bash` stay unblocked so the analyst itself can see the image and write its receipt.
- This is internal orchestration — end users never invoke a vision command directly; `ukit install` plus natural language remains the whole surface. No new commands.

## Project Snapshot

- Project: {{project.name}} | Root: {{project.root}}
- Packs: {{project.stack}} | Frontend: {{stack.frontend}} | Backend API: {{stack.backendApi}} | PostgreSQL: {{stack.postgres}}
- Package manager: {{runtime.packageManager}} | OS: {{runtime.os}} | Node: {{runtime.nodeVersion}} | Provider: {{providers.unic}}

## Working Rules

- Keep scope tight.
- Reuse existing code.
- For explicit implement/apply/fix requests, keep working until the actual edit is made or a real blocker is found; do not stop after a read-only inspection step.
- If routed state still says `pull-indexed-context`, treat it as an internal continuation step, not a stopping point.
- If routed state shows `continuation required` or a stuck-lane rescue mode, finish the named milestone before widening reads or rephrasing the same partial status.
- Never claim "done", "applied", or "fixed" after Read/Grep/analysis alone. Completion language requires concrete Edit/Write evidence in the current turn, plus verification when the change is risky.
- Update `docs/WORKLOG.md` after significant work.
- If source contradicts docs, update docs immediately.
- Use `{{runtime.packageManager}}`.

## DuraOne Skill — Conditional Activation

DuraOne skill chỉ active khi pack `duraone` được cài hoặc `.claude/skills/duraone/SKILL.md` tồn tại.

- Khi active: luôn đọc `.claude/skills/duraone/SKILL.md` trước khi code.
- References:
  - `.claude/skills/duraone/references/frontend.md`
  - `.claude/skills/duraone/references/backend.md`
  - `.claude/skills/duraone/references/sql.md`
  - `.claude/skills/duraone/references/workflow.md`
- Khi không active: dùng generic coding standards + project-specific patterns từ index.
{{codegraphSection}}
