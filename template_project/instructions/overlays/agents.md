## Project Owner Instructions — Codex

When running in Codex, read and follow the root
`PROJECT_IMPORTANT.md` before doing project work. It is the canonical
project-owner instruction source. Do not copy its contents into this file.
If it is missing or unreadable, state that limitation and continue with the
remaining project instructions.

Codex has no hooks, so these gates are yours: `ukit mission capture "<prompt>"` per user request, `ukit mission restore` at session start, `ukit mission restore --full` after a context reset (a plain repeat only prints a short pointer), `ukit mission verify <AC-n|T-n|all> <kind> <ref>` (kind `test` needs `--run`: records the exit code), `ukit mission close-check` before finishing, `ukit mission reply-check --playbook <id> "<reply>"` before a playbook reply; `ukit mission dispatch start <id> "<English brief>"` before a subagent (exit 1 = over the cap: do not spawn), `dispatch end <id>` after; `ukit mission guard "<the command>"` before `git commit`/`git push`/`git tag` or a publish (exit 1 = refused: do not run it); background shells: `ukit mission job start <id> "<command>"` / `job end <id> [completed|failed|killed]`.
<!-- RULE: OWN-01 -->
