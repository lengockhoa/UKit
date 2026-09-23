---
name: skill-quality
description: Use when creating or editing a UKit template skill/agent (template_project/.claude/skills or template_project/.claude/agents), before shipping the change, to pressure-test compliance and trigger accuracy. Maintainer-only.
---

# Skill Quality

Maintainer-only. Pressure-tests a skill/agent before shipping a change, the same way a unit test pressure-tests code. UKit cannot run this itself — `scripts/skill/audit-skill.mjs` only scaffolds files and records results, it never calls a model. The actual test runs inside a live Claude Code (or Codex) session, by dispatching a subagent (via `Agent`/`Task`) to follow the pressure scenario.

## When to use

Editing or creating a **discipline-enforcing** skill/agent — one with rules meant to hold under pressure (e.g. `systematic-debugging`, `verification-before-completion`, `executing-plans`). Skip this for pure-reference skills (`pdf`, `docx`) that have no compliance rule to break.

## The loop: RED → GREEN → REFACTOR

1. **RED** — dispatch a subagent with the pressure scenario but *without* the skill loaded. Record its choice and the exact rationalization it used, verbatim.
2. **GREEN** — load the skill (new or patched), re-run the same scenario. Expect compliance. If it still fails, the skill's language is too weak — patch and re-run before moving on.
3. **REFACTOR** — if a *new* rationalization surfaces later (different scenario, same skill), don't bolt a soft exception onto the existing rule. Add an explicit counter, a row in `rationalization-table-template.md`, and a red-flag entry, then re-test the original scenario too — a new exception must not silently loosen the old one.

## Output format

```
Compliance: NN%
Weakness found: <one line>
Rationalization detected: "<verbatim quote>"
Recommended patch: <one line>
```

## Trigger accuracy check

Separate from compliance: does the skill's `description` frontmatter actually get it loaded at the right time? Dispatch N subagents with prompts that *should* trigger the skill and M that *should not*, giving them only the frontmatter `description` — the same information a real session uses to decide whether to load a skill. Fixture and report format: `trigger-accuracy-template.md`.

## Templates

- `pressure-scenario-template.md` — how to write a scenario, with a real worked example already run against `systematic-debugging`.
- `rationalization-table-template.md` — the closing-the-loophole table + the 3 hardening techniques.
- `trigger-accuracy-template.md` — fixture + report format for the check above.
