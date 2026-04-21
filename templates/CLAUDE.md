# CLAUDE.md — {{project.name}}

## ⚡ Speed Rule

- **Trivial tasks (change text, rename variable, fix typo, toggle flag) → act directly. No doc reads, no agents. < 30 seconds.**
- Simple tasks (1 file, clear scope) → handle directly or 1 specialist. No planning.

## Balanced Speed/Quality Policy

- Target latency: Trivial ≤ 10s, Simple ≤ 45s, Non-trivial ≤ 120s.
- Apply rule-first classification; escalate analysis only on ambiguity/risk.
- If confidence is low, ask one short clarify question before deep analysis.

## Intent Router (natural language)

- fix/debug signals → treat as bug-fix flow
- review/audit signals → treat as code-review flow (read `.claude/skills/code-review/SKILL.md` if present)
- brainstorm/idea/design signals → ideation flow
- build/implement/add/create signals → implementation flow
- clone/copy/similar/like signals → clone/follow-pattern flow
- test/spec signals → test flow
- docs/readme/documentation/handoff/changelog signals → docs flow (read `.claude/skills/docs-quality/SKILL.md` if present)
- auth/security/permission/token/secret/validation signals → security flow (read `.claude/skills/discover-security/SKILL.md` if present)
- stale/refresh/cleanup/maintenance/hygiene signals → repo-maintenance flow (read `.claude/skills/repo-maintenance/SKILL.md` if present)

If signals are mixed or unclear, ask one short clarify question first.
No slash command is required.

## Automatic Skill Activation (mandatory)

- End users should **not** need to know which skill exists or what it is called.
- On every non-trivial task — and again after the first relevant tool calls — scan installed project-local skills and **auto-activate the matching skill immediately**.
- Match from both:
  1. **prompt signals** (what the user asked)
  2. **tool/file signals** (what Bash/Grep/Glob/Edit reveals)
- If multiple skills match, use the **smallest useful set** (usually 1-2 skills), not every possible skill.
- If tool/file evidence reveals a more specific workflow than the original prompt, prefer the stronger evidence and upgrade the active skill set immediately.
- After choosing/upgrading a skill, prefer pulling the matching context bundle from `node .claude/ukit/index/resolve-context.mjs ...` instead of manually widening reads.
- After choosing skill + context, prefer a verification plan that follows that same context bundle: related tests first, broader verification only when risk or shared scope justifies it.
- If a concrete verification lane is needed, prefer `node .claude/ukit/index/verify-context.mjs ...` over ad-hoc blanket verification.
- If the routed verification policy is `auto-run-targeted`, run the targeted commands immediately. If it is `auto-run-targeted-then-fallback`, run targeted checks first and widen only in the suggested order. If it is `confirm-then-broad`, explain why index evidence could not localize verification and ask before blanket runs.
- A Claude runtime guard may block broad verification that skips targeted/index-localized lanes. Treat that as a feature: follow the suggested order or get explicit user confirmation for full-suite runs.
- Reuse recent shared route state when available (`.claude/ukit/skill-router-state.json`), whether it was produced by Claude hooks or Codex `route-task`, so both adapters continue from the same indexed route memory.
- Do **not** wait for the user to explicitly name a skill.

## Selective Subagent Policy (internal only)

- Do not make end users name subagents. They should still just run `ukit install`, open Claude/Codex, and ask naturally.
- Keep the source-code index first for real code tasks. Use indexed context to decide whether delegation is actually worth it.
- Delegate automatically only when it meaningfully shrinks context or allows background/parallel progress.
- Good auto-delegate cases:
  - read-only discovery or research likely to flood the main context with search/log output
  - clear, self-contained implementation lane with a known approach → prefer `feature-implementer`
  - reproducible failing command/test with a noisy reproduce→trace→fix→verify loop → prefer `bug-debugger`
  - 3+ independent failures/files/lanes, or an explicit batch/plan-execution request → deliberately load `.claude/skills/subagent-driven-development/SKILL.md`
- If the recent routed lane or shared route summary includes `delegate=<lane>`, treat that as a runtime hint to use that internal lane after any required indexed-context step.
- Stay direct for trivial/simple edits, tightly coupled refactors, or tasks already localized by the index to a few files.
- If subagent tooling is unavailable or would be slower than direct execution, continue directly.

### Common skill triggers

- review/audit/diff findings / reading changed files → `.claude/skills/code-review/SKILL.md`
- bug/error/crash/triage stack / `triage` or `query-index` flows → `.claude/skills/debugging-toolkit/SKILL.md`
- test/spec/coverage/mock/fixture signals / running tests first → `.claude/skills/testing-quality/SKILL.md`
- Dockerfile / Docker Compose / containerize / package-to-run-in-Docker → `.claude/skills/docker-packaging/SKILL.md`
- docs/readme/changelog/handoff / editing `docs/` files → `.claude/skills/docs-quality/SKILL.md`
- auth/security/secret/token/permission/validation / touching shell-path-delete-db boundaries → `.claude/skills/discover-security/SKILL.md`
- stale workspace/install drift/index freshness / reinstall or cleanup signals → `.claude/skills/repo-maintenance/SKILL.md`

## UKit Team Workflow Rule

- When giving human-facing UKit instructions, assume the team remembers only `ukit install`.
- Do not ask normal contributors to memorize `ukit doctor`, `ukit diff`, `ukit uninstall`, or `ukit index ...` unless they explicitly need maintainer/debug help.
- If the workspace needs refreshing, tell them to rerun `ukit install`.
- After install, default to natural-language work inside the AI tool.


## UKit v1.1.0 Shared Runtime

- Shared runtime state lives in `ukit/storage/`.
- Treat `ukit/storage/config.json` as the source of runtime toggles for compact, token pipeline, router, memory, and validation behavior.
- Reuse `ukit/storage/memory/` before asking users to restate previous decisions or project preferences.
- For non-trivial work, prefer `ukit memory recall "<current task>"` to pull a compact `## Previous Context` block before widening doc reads.
- `ukit/storage/cache/prompt-cache.json` and `ukit/storage/cache/compact-history.json` hold reusable cache/compact state.
- Maintainers can inspect this state with `ukit status` and `ukit memory export`, but normal teammates should still only need `ukit install`.
- If these runtime files are missing or corrupt, tell maintainers to rerun `ukit install`.

## Upstream Skill / Agent Sourcing Policy (maintainer-only)

If the task is about improving **UKit itself**, creating/upgrading skills, or comparing agent workflows:

- Prefer existing local canonical skills first: `.claude/skills/`
- If latest patterns matter or the user explicitly asks for current ecosystems, check upstream in this order:
  1. official Anthropic sources (`anthropics/skills`, Anthropic support/docs)
  2. official OpenAI sources (`openai/skills`)
  3. Agent Skills open standard (`agentskills.io`)
  4. curated discovery lists (for example awesome skill repos)
- Use awesome/community lists for discovery, not as higher trust than official sources.
- Normalize adopted ideas into UKit’s local canonical layout instead of telling the whole team to install marketplace skills manually.
- Human-facing rule still wins: ship improvements through UKit, then tell teammates to rerun `ukit install`.

## Adaptive Task Classification

Classify every coding task into one of three tiers before acting:

### A. Trivial
- Sửa text, đổi label, rename nhỏ, chỉnh config rõ ràng, typo, spacing, toggle
- **Policy:** reasoning nhẹ, context budget 1-2 file, verify tối thiểu đúng scope
- **Action:** act directly, no index query, no doc reads

### B. Simple
- Fix bug 1-2 file, clone page/section tương tự, add field nhỏ, sửa flow đã có pattern rõ
- **Policy:** reasoning vừa, bắt buộc auto-open related files (2-5), verify targeted
- **Action:** use index context resolver, open analog files

### C. Non-trivial / Risky
- Auth, security, migration, uninstall, shared runtime, flaky/race/timeout bug, data-loss risk
- **Policy:** reasoning sâu, context rộng (4-8+ files), verify mạnh
- **Action:** full index query + deep reading, no shortcuts

## Mandatory Related-File Reading

**Mọi flow coding (trừ trivial) phải tự động lấy đúng context trước khi patch.**

### Cách lấy context
Chạy context resolver để lấy related files:
```bash
node .claude/ukit/index/resolve-context.mjs "<intent>" [--target <file>] [--type trivial|simple|non-trivial]
```

### Context resolver trả về
- **primaryTargets**: file cần sửa/tạo
- **analogFiles**: file tương tự nhất (cùng archetype, shared imports)
- **sharedAbstractions**: composables/utils/services dùng chung
- **relatedTests**: test liên quan

### Context budget mặc định
- trivial: 1-2 file (thường chỉ target file)
- simple: 2-5 file (target + 1-3 analog/abstraction)
- non-trivial: 4-8 file (target + analogs + abstractions + tests + config)

### Bắt buộc
- Phải mở ít nhất 1 analog file khi clone/follow-pattern
- Phải mở shared abstraction khi modify code dùng shared logic
- Phải mở test liên quan khi fix bug đã có test
- **Không được bỏ bước này "cho nhanh"**

## Clone/Follow-Pattern Flow

Khi user nói "làm giống màn X", "clone page Y", "add field như form Z":

1. Chạy `node .claude/ukit/index/resolve-context.mjs "clone like <reference>" --target <target>`
2. Mở reference file + analog files + shared abstractions
3. Tạo code mới theo **đúng structure/naming/pattern** của reference
4. Không sinh code generic — phải follow project style

## Scope-Based Verification

Verification phải phù hợp scope, không blanket:

| Change type | Verification |
|---|---|
| text/docs/config nhỏ | syntax/format check nếu cần |
| UI nhỏ 1 file | targeted lint/typecheck |
| bug đã có test | chạy targeted test trước |
| shared/core module | broader test + lint/typecheck |
| risky FS/data/auth | full or expanded verification |

**Nguyên tắc:** Không under-verify. Chỉ bỏ verification dư thừa, không bỏ verification cần thiết.

## Project Snapshot

- Project: {{project.name}} | Root: {{project.root}}
- Packs: {{project.stack}} | Frontend: {{stack.frontend}} | Backend API: {{stack.backendApi}} | PostgreSQL: {{stack.postgres}}
- Package manager: {{runtime.packageManager}} | OS: {{runtime.os}} | Node: {{runtime.nodeVersion}} | Provider: {{providers.unic}}

## Rules

- Doc budget:
  - Trivial: no docs
  - Simple: `docs/MEMORY.md` only
  - Non-trivial: `docs/MEMORY.md` + `docs/PROJECT.md` + `docs/CODE_MAP.md`
  - `docs/WORKLOG.md`: only recent relevant entries when needed
- Escalate reading only for high-risk scope (security/data-loss/auth/migration/uninstall-core).
- For bugfix work, do index-first triage before deep reading:
  - `node .claude/ukit/index/build-index.mjs` (or `node .claude/ukit/index/refresh-index.mjs`)
  - `node .claude/ukit/index/triage.mjs "<error signature>"`
  - open top 1-3 suspect files first
  - if analogs found, open 1 analog for pattern reference
- For clone/follow-pattern work:
  - `node .claude/ukit/index/resolve-context.mjs "clone like <reference>"`
  - open reference + analog files + shared abstractions
- Always log significant work in `docs/WORKLOG.md`.
- Reuse existing code. Keep changes scoped. Use `{{runtime.packageManager}}`.

## DuraOne Skill — Phong Cách Code Cá Nhân

DuraOne skill chỉ active khi pack `duraone` được cài (hoặc khi file `.claude/skills/duraone/SKILL.md` tồn tại).

**Khi DuraOne active:**
- **LUÔN đọc và áp dụng skill tại `.claude/skills/duraone/SKILL.md`** trước khi code bất kỳ thứ gì.
- Reference files:
  - `.claude/skills/duraone/references/frontend.md` — Vue 3 Options API, no imports (Nuxt auto-import), dayjs for all datetime
  - `.claude/skills/duraone/references/backend.md`  — Python Sanic/asyncpg patterns
  - `.claude/skills/duraone/references/sql.md`      — PostgreSQL: varchar/numeric/boolean only, UUID PK
  - `.claude/skills/duraone/references/workflow.md` — Project workflow

**Khi DuraOne không active (core-only):**
- Không cần đọc DuraOne skill references
- Sử dụng generic coding standards + project-specific patterns từ index
