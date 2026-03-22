# AGENTS.md — {{project.name}}

## ⚡ Speed Rule

- **Trivial tasks (change text, rename variable, fix typo, toggle flag, adjust spacing) → act directly. No doc reads, no planning. < 30 seconds.**
- Simple tasks (1 file, clear scope) → handle directly, no agents needed.

## Context to Load First — Graduated by Task Size

- **Trivial** (< 30s — typo, rename, toggle): skip docs entirely.
- **Simple** (1 file, clear scope): read `docs/MEMORY.md` only — quick constraints check.
- **Non-trivial** (multi-file, unclear scope, bugs): full sequence:
  - `docs/MEMORY.md` — decisions, constraints, known bugs
  - `docs/PROJECT.md` — architecture, business rules, dangerous areas
  - `docs/CODE_MAP.md` — structural index (if it exists)
  - `docs/WORKLOG.md` — when continuing prior work or debugging

## Operating Rules

- Keep scope tight to requested behavior.
- Prefer the smallest correct change set.
- Reuse existing code paths before creating new ones.
- Preserve security basics (validation, injection-safe changes).
- Add/update tests when touched behavior is already covered.
- **ALWAYS record implementation steps in `docs/WORKLOG.md`** — mandatory after every non-trivial task.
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

## Completion Checklist

- Requirements implemented
- No unrelated changes
- Verification commands executed and reported (run applicable checks: `{{runtime.packageManager}} test`, `{{runtime.packageManager}} lint`, `{{runtime.packageManager}} typecheck`)
