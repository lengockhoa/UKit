# AGENTS.md — {{project.name}}
<!-- generated: templates/instructions/ — edit sources, then yarn docs:render -->

## Core Rule
<!-- RULES: CORE-01 CORE-02 -->
- Human-facing UKit workflow collapses to one remembered command: `ukit install`.
- After install, default to natural-language work inside **Claude Code / Codex / OpenCode / omp**.
- **Quality first, then speed, then token discipline.**
- **Never stop after read-only steps** — implement/apply/fix requests continue to Edit/Write + verification in the same turn.

## Fast Classification
<!-- RULE: CLS-01 -->
- **Trivial** — typo, label, small rename, spacing, toggle flag, obvious config change. Act directly. No doc reads, planning, index, or agents.
<!-- RULE: CLS-02 -->
- **Simple** — 1-2 files, clear scope, existing pattern. Handle directly; pull only the smallest useful context via resolver or targeted read.
<!-- RULE: CLS-03 -->
- **Non-trivial / Risky** — auth, security, migration, uninstall, shared runtime, race/flaky, data-loss. Read deeper, verify harder; index-first loop → skill activation → targeted verification.

## Execution Contract (mandatory)
<!-- RULE: EXEC-01 -->
- For explicit implement/apply/fix requests, **continue until the actual edit is made** or a real blocker is found — never stop after a read-only inspection step.
<!-- RULE: EXEC-03 -->
- Routed states like `pull-indexed-context` or `continuation required` — treat it as an internal continuation step, not a stopping point; finish the named milestone before widening reads.
<!-- RULE: EXEC-02 -->
- **Do NOT say "done"/"applied"/"fixed" after Read/Grep/analysis alone** — completion wording requires concrete Edit/Write evidence this turn, plus verification when scope is risky.
<!-- RULE: EXEC-04 -->
- **Every stop says why — no silent idle.** Turns ending on a user-only action open with `WAITING ON YOU: <command/action>` plus a one-shot wakeup (~20-30 min) when available — an ended turn cannot observe external changes, so without it idle looks identical to a stall. Report any error verbatim the same turn.

## Stall & Wait Reporting
<!-- RULE: STALL-01 -->
- Announce long waits as they happen: `Waiting for API response / tool result — will keep retrying; check your network/API provider if this persists`. Surface any API/tool error **verbatim** in the same turn, and name network/API as the suspect on long stalls — **never blame UKit**. This guidance makes the model's side of a wait visible; it cannot detect a stall inside the host's own request loop.
<!-- RULE: STALL-02 -->
- Every stop still says why (Execution Contract EXEC-04) — the stall rules above extend it, they do not replace it.
<!-- RULE: STALL-03 -->
- **Conditional workaround only:** fall back to one tool call per assistant message ONLY when malformed/concatenated tool-input errors are observed or the harness version is known-affected — otherwise keep using legitimate parallel calls; serializing healthy hosts contradicts batching guidance.

## Long-Run Continuity
<!-- RULES: LONG-01 LONG-02 -->
- Near token-cap: **LAND one thing** end-to-end (edit + verify, ≤3 tool calls), **DEFER** the rest into `docs/STATUS.md` or bounded `docs/AI_HANDOFF/` tasks, **DELEGATE** broad work to subagents. Only then compact.
- After any compact or handoff: continue from persisted disk state — never reread pre-compact context; delegate broad work, keep replies short.
- A run ends only on completion evidence, a genuine blocker, or a user-only action — every stop names its reason. Detail: `docs/UKIT_INTERNALS.md`.

## Index-First Loop
For any task needing code context:

<!-- RULE: IDX-01 -->
1. Check the index is fresh (`.cache/index/`); if stale/missing, refresh via `node .claude/ukit/index/refresh-index.mjs`.
2. Query files: `node .claude/ukit/index/query-index.mjs "<error|symbol|path>"`; bug signatures: `triage.mjs "<error signature>"`.
<!-- RULE: IDX-02 -->
3. Open only the **top 1-3 suspect files first**, then widen if needed — the `outline:` block lets you jump straight to `Read(file, offset=<line>)`.
<!-- RULE: IDX-03 -->
   The outline locates code; it does not describe behaviour — **any code you are about to change must still be read**.
4. For analog/reuse patterns, check `resolve-context`. Non-code lanes (docs-only, status, task queue) skip the source-code index.

## Automatic Skill Activation (mandatory)
<!-- RULE: SKILL-01 -->
- On every non-trivial task — and again after the first relevant tool calls — inspect installed project-local skills and **auto-activate the matching skill immediately**; end users should not need skill names. Match from prompt wording and tool/file evidence.
<!-- RULES: SKILL-02 SKILL-03 -->
- Use the smallest effective set (usually 1-2 skills); if evidence sharpens, upgrade the active skill choice immediately.
- Prefer routed context/verification over ad-hoc broad reading; reuse `.claude/ukit/skill-router-state.json` compact route memory.

### Common skill triggers

- review / audit / diff / PR feedback → `code-review` · bug / error / crash / triage → `debugging-toolkit` · test / spec / coverage / fixture → `testing-quality`
- docs / README / changelog / handoff / `docs/` edits → `docs-quality` (`.claude/skills/docs-quality/SKILL.md`) · open-ended / status / continue / queued task → `next-step` · wrap up / `docs/STATUS.md` update → `update-status`
- auth / security / token / permission / risky work → `discover-security` · stale workspace / reinstall / cleanup → `repo-maintenance` (all under `.claude/skills/<name>/SKILL.md`)

## Internal Helper Policy
<!-- RULES: HELP-01 HELP-02 -->
- Prefer the internal index helpers (`node .claude/ukit/index/route-task.mjs`, `resolve-context.mjs`, `verify-context.mjs`) for routing, related-file context, and verification.
- **Do not ask normal contributors to run internal helper commands** or memorize maintainer commands (`ukit doctor`, `ukit diff`, `ukit uninstall`) — run them yourself.
<!-- RULE: FALLBACK-01 -->
- Missing/corrupt runtime files or stale workspace → tell maintainers to rerun `ukit install`. Detail: `docs/UKIT_INTERNALS.md`.

## Skill Quality (maintainer-only)
- When editing a template skill/agent under `templates/.claude/`, read `.claude/skills/skill-quality/SKILL.md` before shipping.

## UKit v{{ukit.version}} Shared Runtime
- Runtime state lives in `.ukit/storage/`; `.ukit/storage/config.json` holds runtime toggles (compact, token pipeline, router, memory, validation, Safe Patch).
- Reuse `.ukit/storage/memory/` + `ukit memory recall "<current task>"` before asking users to restate decisions; `ukit memory learn` surfaces pending proposals, `ukit memory promote` writes approved rules to MEMORY.md, `ukit memory episode` records session episodes; inspect via `ukit status` / `ukit memory export`.
- Route memory: `.claude/ukit/skill-router-state.json` — reuse compact `previous-context`/`recent-output` first. Cache state: `.ukit/storage/cache/{output-history.json,retriever-lanes.jsonl}`, tee/. Lifecycle hooks all degrade to exit 0 (SessionEnd `session-episode.sh` auto-writes episodes; full map: `docs/UKIT_INTERNALS.md`). Missing/corrupt runtime or old `ukit/` root → rerun `ukit install`. Detail: `docs/UKIT_INTERNALS.md`.

## Prompt Caching
<!-- RULES: CTX-01 CTX-02 CTX-03 CTX-04 CTX-05 CTX-06 CTX-07 CTX-08 CTX-09 CTX-10 -->
- Full ruleset: `docs/PROMPT_CACHING.md` (read on demand; not loaded every session).
- CTX-01 deterministic segment bytes · CTX-02 keep roles and order · CTX-03 keep tool IDs and continuation state · CTX-04 no clock/random IDs in static blocks · CTX-05 compaction starts a new epoch · CTX-06 never change data to match a cache · CTX-07 no unconfirmed cache fields · CTX-08 tool-result reuse needs valid freshness · CTX-09 missing usage is unknown, not zero · CTX-10 never cut a required check to reduce calls.

## Safe Patch Protocol
<!-- RULES: SAFE-02 SAFE-03 SAFE-01 -->
- Risky/shared/large edits: prefer unique current-file anchors over line numbers or stale pasted blocks; if `old_string` is missing/ambiguous, re-read current source and ask whether to apply as-is, adapt, or skip.
- Preserve UTF-8 BOM/no-BOM and LF/CRLF for existing multilingual/user-authored files. Helper: `node .claude/ukit/index/safe-patch.mjs`; detail: `docs/UKIT_INTERNALS.md`.

## Handoff Quality Gate — OPT-IN
<!-- RULE: HAND-01 -->
CHỈ kích hoạt khi task đi qua `docs/AI_HANDOFF/` (user nói "execute task TASK-xxx" hoặc target là `docs/AI_HANDOFF/tasks/*.md`). Daily prompt → KHÔNG đụng, flow cũ giữ nguyên.

Khi Handoff mode: đọc `docs/AI_HANDOFF/RULES.md` để biết 4 phase (Idea+Plan → Create Tasks → Implement+Test → Review+Test) + state machine + self-report model. Config: `.ukit/storage/config.json` → `handoff.*`.

## Context + Verification Budget
<!-- RULE: BUDGET-01 -->
- **Trivial**: no docs, no index query unless the file target is unclear. **Simple**: `docs/MEMORY.md` only + resolver-selected files/tests. **Non-trivial**: `docs/MEMORY.md` + `docs/PROJECT.md` + `docs/CODE_MAP.md`.
<!-- RULES: BUDGET-02 BUDGET-03 -->
- `docs/STATUS.md` for open-ended/continue prompts; `docs/TASKS.md` only for queued-task prompts; `docs/WORKLOG.md` recent entries only (archive overflow). Verification: targeted first, widen only on risk/shared scope, ask before blanket broad runs.

## Living Status Workflow
<!-- RULE: STATUS-01 -->
- `docs/STATUS.md` captures compact current state — not source truth, never replaces source/index-first investigation.
- "What next?"/"continue" → `next-step` with a freshness cue; after meaningful work → `update-status`. `docs/TASKS.md` is the local AI task queue — prefer `Ready for AI`. Detail: `docs/UKIT_INTERNALS.md`.

## Small-Task Maintainer (internal)
<!-- RULE: SUBAG-02 -->
- The `ukit-small-task-maintainer` subagent (`subagents.smallTaskModel`, default `unic-lite`) handles safe/reversible UKit chores as a sidecar lane — never block or slow the user task; risky work hands back to the main model. Detail: `docs/UKIT_INTERNALS.md`.

## Post-Edit Sidecar Review (internal)
- When routed state's `routeSummary.line` carries `review=code-reviewer(diff)`, launch `code-reviewer` in background (`smart` tier) **only after** write + verification evidence; findings advisory — never block the reported completion. Detail: `docs/UKIT_INTERNALS.md`.

## Selective Subagent Policy (internal only)
<!-- RULE: SUBAG-01 -->
- Direct execution is default for trivial/simple work; delegate only on meaningful context shrink or parallel gains (noisy side lanes, 3+ independent failures, batch plans). Never ask end users to name agents or remember agent commands.

## Adaptive Autonomy
<!-- RULE: AUTO-01 -->
- `autonomy.level` in `.ukit/storage/config.json` controls how much UKit acts without asking: `conservative` (ask more), `balanced` (default), `free-run` (auto-run more), `vibecode` (one prompt to a finished result; the gate stops only on completion evidence, a genuine blocker, or a dangerous-command decision). End users should not need to change it.

## Unattended Completion Loop
<!-- RULE: UNATTENDED-01 -->
- Under `orchestration.permissionMode: unattended` there is no human in the
  loop — the loop is UNDERSTAND → PLAN → IMPLEMENT → VERIFY → FIX → REVERIFY
  → COMPLETE. A turn ends only on COMPLETE evidence, a real external blocker,
  or a deny decision.
<!-- RULE: UNATTENDED-02 -->
- `maxAttemptsPerFailure: 5` per failing verification, `maxRecoveryStrategies:
  3` distinct fix strategies before reassessing — retry the same edit, fix the
  cause differently, then reduce scope/approach; do not loop one strategy.
<!-- RULE: UNATTENDED-03 -->
- BLOCKED only on true external blockers: missing credentials, dead service,
  unreachable network/API. Test failures, lint errors, review findings, and
  ambiguity are NOT blockers — they feed FIX.
<!-- RULE: UNATTENDED-04 -->
- A deny (hook/gate/permission) never becomes a question: pick the next safer
  alternative that satisfies the intent and record the substitution. Never
  emit "do you want me to…" — decide and proceed.

## 3-Tier Model Routing
<!-- RULES: TIER-01 TIER-02 -->
**Internal orchestration only — end users still just use natural language. No new commands.**

| Tier | Generic alias | Claude model | Typical tasks |
|------|--------------|--------------|---------------|
| lite | `unic-lite` | claude-haiku | Reads, git queries, bash summaries, small doc edits |
| code | `unic-code` | claude-sonnet | Normal coding, local fixes, shared edits, builds, debugging, impact mapping |
| smart | `unic-smart` | claude-opus | Release review/audit, escalated deep reasoning after repeated failure |

- A tier takes effect only when work is handed to an agent whose definition binds that model (`model:` frontmatter in `.claude/agents/*.md`; `model:` `@lite`/`@code`/`@smart`/`@vision` in `.omp/agents/*.md` via `modelRoles`) — the main session model never changes mid-turn.
- Contract map: `tiny-fix` → lite · `local-fix`, `local-build`, `shared-edit`, `find-cause`, `map-impact` → code · `review-release` → smart. Escalation: same file/symbol failing `debugLoopThreshold` (default 2) times routes the next attempt one tier higher, capped at `smart`.
- `unic-vision` is a capability lane, not a cost tier — unverified vision must never guess image contents; route images to `ukit-vision-analyst`. Harness table: `docs/UKIT_INTERNALS.md`.

## Session Start — OpenCode

<!-- RULE: HOST-OC-01 -->
At the start of every OpenCode session, before working on the first task:
1. Reuse matching route hints from `.claude/ukit/skill-router-state.json`; scan `.claude/skills/` (listing only) and read a SKILL.md only when a task triggers it.
2. For every non-trivial task, run `/ukit-route <task summary>` for skill + context hints **before** writing code; if it names a skill, read that SKILL.md — do not skip. When `router.enabled: true` in `.ukit/storage/config.json`, prefer router output over guessing; treat it as internal continuation — continue to edit/verify, don't stop.

## Project Owner Instructions — Codex and OpenCode

When running in Codex or OpenCode, read and follow the root
`PROJECT_IMPORTANT.md` before doing project work. It is the canonical
project-owner instruction source. Do not copy its contents into this file.
If it is missing or unreadable, state that limitation and continue with the
remaining project instructions.
<!-- RULES: OWN-01 HOST-OWN-01 -->
## Skills
- Canonical skills live in `.claude/skills/`; adapter mirrors may exist (`.codex/skills/` → symlink). **omp** reads `.claude/skills/` via its `claude` discovery provider.
- **OpenCode**: reads `AGENTS.md` at session start only — it does NOT auto-load skills; the model must explicitly read the triggered SKILL.md.
- `ukit-*` commands in `opencode.json` are internal helper entrypoints — never ask end users to run them.

## Project Snapshot
- Project: {{project.name}} | Root: {{project.root}}
- Packs: {{project.stack}} | Frontend: {{stack.frontend}} | Backend API: {{stack.backendApi}} | PostgreSQL: {{stack.postgres}}
- Package manager: {{runtime.packageManager}} | OS: {{runtime.os}} | Node: {{runtime.nodeVersion}} | Provider: {{providers.unic}}

## Working Rules
- Keep scope tight, prefer the smallest correct change set, and reuse existing code.
- Update `docs/WORKLOG.md` after significant work; if source contradicts docs, update docs immediately.
- Use `{{runtime.packageManager}}`.

## DuraOne Skill — Conditional Activation
<!-- RULE: DURA-01 -->
DuraOne skill chỉ active khi pack `duraone` được cài hoặc `.claude/skills/duraone/SKILL.md` tồn tại — khi active, luôn đọc SKILL.md + references trước khi code; khi không, dùng generic standards + index patterns. Chi tiết: `docs/UKIT_INTERNALS.md`.

## Completion Checklist
- Requirements implemented · No unrelated changes · Verification executed and reported · Docs updated when source truth changed.

## Handoff Fullstack Rules
<!-- RULE: HAND-02 -->
- `docs/AI_HANDOFF/RUN.md` là run cursor có thẩm quyền; `Phase:` ≠ `done`/`blocked` nghĩa là run còn sống — Stop gate từ chối stop và trả về `Next:` step.
- Recap/checkpoint không bao giờ là completion — chỉ `HANDOFF FULLSTACK COMPLETE` (sau `Phase: done`) hoặc `HANDOFF FULLSTACK BLOCKED` (sau `Phase: blocked`) mới kết thúc run. Resume tự động mọi task chưa xong (current, legacy, pending, interrupted, recovery `-R<n>`).
- Kết thúc cycle: docs sync → archive `docs/AI_HANDOFF/archive/cycle-NN/` → `Phase: done`. `handoff-clear` bắt buộc đóng RUN.md. Full rules: `docs/AI_HANDOFF/RULES.md`.

## Compact Instructions
Khi compact giữa một handoff run: giữ lại goal, RUN.md path + phase hiện tại, task inventory, task đang làm, `Next:` step, blockers, verification evidence, commits, worktree/copy-back state, và quy tắc "compact không phải completion". Sau compact: đọc lại RUN.md + INDEX.md rồi chạy tiếp `Next:` ngay.
{{codegraphSection}}
