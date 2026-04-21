# AGENTS.md — {{project.name}}

## ⚡ Speed Rule

- **Trivial tasks (change text, rename variable, fix typo, toggle flag, adjust spacing) → act directly. No doc reads, no planning. < 30 seconds.**
- Simple tasks (1 file, clear scope) → handle directly, no agents needed.

## Balanced Speed/Quality Policy

- Target latency:
  - Trivial ≤ 10s
  - Simple ≤ 45s
  - Non-trivial ≤ 120s
- Use **rule-first classification**. Only escalate to deeper analysis when risk/ambiguity is real.
- Quality is priority, but avoid default over-analysis.

## Natural-Language Intent Router (no slash commands)

Route by user wording first, then apply complexity guard:

- **Fix/Debug**: fix, bug, error, crash, broken, failing, lỗi, sửa, debug
- **Review/Audit**: review, audit, check quality, kiểm tra, soát code → use `.claude/skills/code-review/SKILL.md` when present
- **Brainstorm/Design**: brainstorm, idea, design, plan, hướng đi
- **Build/Implement**: implement, feature, add, create, build, làm tính năng
- **Clone/Follow-Pattern**: clone, copy, similar, like, same as, giống, tương tự
- **Test**: test, spec, coverage, viết test
- **Docs**: docs, README, documentation, handoff, changelog, tài liệu → use `.claude/skills/docs-quality/SKILL.md` when present
- **Maintenance/Hygiene**: stale, refresh, cleanup, maintenance, hygiene, reinstall, workspace drift → use `.claude/skills/repo-maintenance/SKILL.md` when present

If intent confidence is low, ask **one short clarifying question** before acting.
Do not require `/ukit` or any slash command.

## Automatic Skill Activation (mandatory)

- End users should **not** need to know skill names.
- For every non-trivial task — and again after the first relevant tool calls — inspect installed project-local skills and **auto-activate the matching skill immediately**.
- Match using both:
  1. user prompt wording
  2. tool/file evidence from read/search/edit/test commands
- If more than one skill matches, load the **smallest effective set** (usually 1-2).
- If tool/file evidence becomes more specific than the original prompt, upgrade the active skill choice immediately.
- After choosing/upgrading a skill, prefer pulling the matching file bundle from `node .claude/ukit/index/resolve-context.mjs ...`.
- After choosing skill + context, prefer related tests first and expand verification only when scope/risk requires it.
- If a concrete verification lane is needed, prefer `node .claude/ukit/index/verify-context.mjs ...`.
- Follow the routed verification policy: auto-run targeted checks when localized, widen in order for shared/risky scope, and ask before blanket broad runs when no related test evidence exists.
- Claude runtime hooks may block broad verification that jumps ahead of the routed policy. When that happens, use the indexed targeted lane first or get explicit confirmation for the full suite.
- Reuse recent shared route state from `.claude/ukit/skill-router-state.json` when present so installed adapters continue from the same route memory instead of recomputing blindly.
- Do not wait for explicit “use skill X” wording.

### Common skill triggers

- review/audit/diff/PR feedback → `.claude/skills/code-review/SKILL.md`
- bug/error/crash/triage/failing path → `.claude/skills/debugging-toolkit/SKILL.md`
- test/spec/coverage/mock/fixture → `.claude/skills/testing-quality/SKILL.md`
- Dockerfile / Docker Compose / containerize / package-to-run-in-Docker → `.claude/skills/docker-packaging/SKILL.md`
- docs/readme/changelog/handoff or editing `docs/` → `.claude/skills/docs-quality/SKILL.md`
- auth/security/secret/token/permission/validation or risky shell/path/delete/db boundaries → `.claude/skills/discover-security/SKILL.md`
- stale workspace/reinstall/index freshness/cleanup → `.claude/skills/repo-maintenance/SKILL.md`

## UKit Team Workflow Rule

- Human-facing UKit guidance should optimize for one remembered command: `ukit install`.
- Do not teach normal contributors `ukit doctor`, `ukit diff`, `ukit uninstall`, or `ukit index ...` unless the task is explicitly maintainer/debugging UKit itself.
- If the workspace needs a refresh, prefer telling them to rerun `ukit install`.
- After install, assume the normal path is natural-language work in Claude/Codex/OpenCode.


## UKit v1.1.0 Shared Runtime

- Shared runtime state lives in `ukit/storage/`.
- Treat `ukit/storage/config.json` as the source of runtime toggles for compact, token pipeline, router, memory, and validation behavior.
- Reuse `ukit/storage/memory/` before asking users to restate previous decisions or project preferences.
- For non-trivial work, prefer `ukit memory recall "<current task>"` to pull a compact `## Previous Context` block before widening doc reads.
- `ukit/storage/cache/prompt-cache.json` and `ukit/storage/cache/compact-history.json` hold reusable cache/compact state.
- Maintainers can inspect this state with `ukit status` and `ukit memory export`, but normal teammates should still only need `ukit install`.
- If these runtime files are missing or corrupt, tell maintainers to rerun `ukit install`.

## Upstream Skill / Agent Sourcing Policy (maintainer-only)

When the task is about improving UKit, upgrading skills, creating agents, or comparing workflow patterns:

- Reuse local canonical skills first: `.claude/skills/`
- If current upstream patterns matter, check sources in this priority order:
  1. official Anthropic sources
  2. official OpenAI sources
  3. Agent Skills open standard
  4. curated awesome/community lists
- Treat awesome/community lists as discovery inputs, not higher trust than official sources.
- If adopting an external skill idea, normalize it into UKit’s canonical structure instead of asking normal contributors to install it manually.
- The human workflow rule still wins: teammates should still only need `ukit install`.

## Adaptive Task Classification

### A. Trivial
- Sửa text, đổi label, rename nhỏ, typo, spacing, toggle flag, config rõ ràng
- **Policy:** reasoning nhẹ, context 1-2 file, verify tối thiểu
- **Action:** act directly, no index query

### B. Simple
- Fix bug 1-2 file, clone page/section, add field nhỏ, sửa flow có pattern rõ
- **Policy:** reasoning vừa, auto-open related files (2-5), verify targeted
- **Action:** use context resolver, open analog files

### C. Non-trivial / Risky
- Auth, security, migration, uninstall, shared runtime, flaky/race/timeout, data-loss
- **Policy:** reasoning sâu, context rộng (4-8+), verify mạnh
- **Action:** full index + deep reading, no shortcuts

## Mandatory Related-File Reading (Simple + Non-trivial)

```bash
node .claude/ukit/index/resolve-context.mjs "<intent>" [--target <file>] [--type trivial|simple|non-trivial]
```

Returns: primaryTargets, analogFiles, sharedAbstractions, relatedTests.

**Bắt buộc:**
- Clone/follow-pattern: phải mở ít nhất 1 analog file
- Modify shared logic: phải mở shared abstraction
- Fix bug có test: phải mở test liên quan

## Agent Policy (minimal set, auto but narrow)

- Default to direct execution for trivial/simple tasks.
- Keep specialist use minimal: `feature-implementer` (clear implementation lanes) and `bug-debugger` (reproducible debug lanes).
- For real code work, resolve indexed context first; only delegate after the index shows a lane broad/noisy enough that delegation is actually cheaper.
- Auto-use a specialist subagent only when it creates a real win in context isolation, latency, or parallel progress.
- Good delegation triggers:
  - noisy side lane (large logs, repo-wide search output, broad test output, external research) that would pollute the main context
  - 3+ independent failures/files/checks that can be investigated separately
  - explicit batch/plan execution with separable steps
  - larger implementation or debugging lane that can return a concise summary back to the main thread
- If recent routed state includes `delegate=<lane>`, treat it as a runtime hint to use that internal lane after any required indexed-context step.
- Stay direct in the main conversation when:
  - the task is trivial/simple, or index routing already localized the work to 1-3 tightly coupled files
  - the work is interactive, ambiguous, or needs frequent course correction
  - the steps share too much context for handoff to save time
- If the heuristics clearly match a plan/batch execution case, deliberately load `.claude/skills/subagent-driven-development/SKILL.md`; do not make it the default first route for normal tasks.
- Subagents are internal orchestration only. Do not ask end users to name agents or remember agent commands; they should still just run `ukit install` and ask naturally.
- Do not depend on orchestrator/reviewer/documenter/library agents for normal workflow.

## Graduated Doc Budget (rule-first)

- **Trivial**: read 0 docs.
- **Simple**: read `docs/MEMORY.md` only (constraints + known bugs sections first).
- **Non-trivial**: read `docs/MEMORY.md` + `docs/PROJECT.md` + `docs/CODE_MAP.md`.
- **WORKLOG**: read only recent, relevant entries when continuing prior work/debugging.

### Debug fast path (index-first)

- For bug/debug intents, run index triage before deep reading:
  1. `node .claude/ukit/index/build-index.mjs` (or `node .claude/ukit/index/refresh-index.mjs`)
  2. `node .claude/ukit/index/triage.mjs "<error signature>"`
  3. Open top 1-3 suspect files first
  4. If analogs found, open 1 analog for pattern reference
- Escalate to deep-dive docs/source only after 2 failed 15-minute loops or when bug is flaky/race/timeout.

### Clone/follow-pattern fast path

- For clone/similar intents:
  1. `node .claude/ukit/index/resolve-context.mjs "clone like <reference>"`
  2. Open reference + analog files + shared abstractions
  3. Create new code following reference structure/naming/pattern
- Do not generate generic code — must follow project style.

Escalate doc tier only if:
- confidence is low, or
- request is ambiguous with multiple valid interpretations, or
- high-risk scope (security, migrations, data loss, auth, uninstall/core FS logic), or
- source/doc mismatch needs clarification.

## Scope-Based Verification

| Change type | Verification |
|---|---|
| text/docs/config nhỏ | syntax/format check nếu cần |
| UI nhỏ 1 file | targeted lint/typecheck |
| bug đã có test | chạy targeted test |
| shared/core module | broader test + lint/typecheck |
| risky FS/data/auth | full verification |

Không under-verify. Chỉ bỏ verification dư thừa.

## Operating Rules

- Keep scope tight to requested behavior.
- Prefer the smallest correct change set.
- Reuse existing code paths before creating new ones.
- Preserve security basics (validation, injection-safe changes).
- Add/update tests when touched behavior is already covered.
- Record significant implementation steps in `docs/WORKLOG.md` (non-trivial or notable changes).
- If source contradicts docs → **update docs immediately**. Source is always truth.
- Use `{{runtime.packageManager}}` as the package manager.
- If a request is ambiguous or has multiple valid interpretations, ask a short clarifying question before changing code.
- For destructive or high-risk terminal actions, explain risk briefly and ask the user to run the command manually.

## Environment Snapshot

- Project name: {{project.name}}
- Detected packs: {{project.stack}}
- Frontend detected: {{stack.frontend}}
- Backend API detected: {{stack.backendApi}}
- PostgreSQL detected: {{stack.postgres}}
- Package manager: {{runtime.packageManager}}

## Skills

Skills are available in `.claude/skills/` (canonical). Adapter paths (for example `.antigravity/skills/`) may also be created depending on selected install tools.
OpenCode reads `AGENTS.md` plus the canonical `.claude/skills/` tree natively, so UKit keeps the OpenCode adapter lean and avoids creating a duplicate `.opencode/skills/` mirror.

### DuraOne Skill — Conditional Activation

DuraOne skill chỉ active khi pack `duraone` được cài (hoặc khi file `.claude/skills/duraone/SKILL.md` tồn tại).

**Khi DuraOne active:**
- **ALWAYS read `.claude/skills/duraone/SKILL.md` before writing any code.**
- Reference files:
  - `.claude/skills/duraone/references/frontend.md` — Vue 3 Options API, no imports (Nuxt auto-import), **dayjs for all datetime**
  - `.claude/skills/duraone/references/backend.md`  — Python Sanic/asyncpg
  - `.claude/skills/duraone/references/sql.md`      — PostgreSQL: varchar/numeric/boolean only, UUID PK
  - `.claude/skills/duraone/references/workflow.md` — Full feature workflow (SQL → BE → FE)

**Khi DuraOne không active (core-only):**
- Không cần đọc DuraOne references
- Use generic coding standards + project patterns từ index

## Completion Checklist

- Requirements implemented
- No unrelated changes
- Verification commands executed and reported (run applicable checks: `{{runtime.packageManager}} test`, `{{runtime.packageManager}} lint`, `{{runtime.packageManager}} typecheck`)
