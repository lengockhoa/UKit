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
