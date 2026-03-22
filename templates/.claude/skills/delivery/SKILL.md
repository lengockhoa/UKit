---
name: delivery
description: Project delivery workflow and quality gates for UKit templates.
---

# Delivery Skill

Project: {{project.name}} | Stack: {{project.stack}}

## Execution Rules

- Act first, explain after. Smallest correct change set.
- Review gate for non-trivial edits (>3 files or >50 lines).
- Reuse existing code. No drive-by refactors.

## Docs-Centric Principle

**Docs are the center.** Read docs first, write docs last.
Token cost is acceptable: accurate docs prevent wasted debugging cycles and wrong root cause guesses.
**Source is always truth.** If source contradicts docs → update docs immediately before continuing.

Docs reading is **graduated by task size**:
- Trivial (< 30s): skip docs entirely.
- Simple (1 file, clear scope): `MEMORY.md` only — quick constraints check.
- Non-trivial (multi-file, unclear scope, bugs): full Tier 1 sequence below.

## 3-Tier Reading Strategy

Read in order. Never skip to Tier 3 without Tier 1+2.

**Tier 1 — Docs** (always first, cheapest context):
- `docs/MEMORY.md` → decisions, constraints, known bugs, open risks
- `docs/PROJECT.md` → architecture, business rules, dangerous areas
- `docs/CODE_MAP.md` → structural index (if it exists)
- Recent `docs/WORKLOG.md` → when continuing prior work or debugging

**Tier 2 — Structure Scan** (before opening source files):
- Glob file tree → know what exists where
- Grep function/class/export signatures → understand shape without full reads
- Narrows exactly which files to open in Tier 3

**Tier 3 — Targeted Source Reads** (only what is needed):
- Read only the specific files relevant to the task
- If source contradicts docs → **source wins, update docs before proceeding**

## Docs Discipline

After any non-trivial task, AI must update docs proactively — **do not wait to be asked**:

- **MEMORY.md** ⭐ — **most critical**. Always ask after any task: "What did I learn about this system?" Write it if durable: new decision, constraint, bug pattern, open risk, or handoff note.
- **WORKLOG** — always: date, what was done, files changed, verification, outcome
- **PROJECT.md** — when: new module added, business rule clarified, dangerous area identified
- **CODE_MAP.md** — when: module structure changes, new integration added, new dangerous area found

**AI must infer docs content from source**, not wait for user to dictate it. If a section is empty, read source and fill it in. If docs are stale, update them to match source before continuing.

## Workflow

1. **Orient** — Tier 1: read docs, form hypothesis about the system
2. **Scan** — Tier 2: Glob + Grep to verify hypothesis, find relevant files
3. **Verify** — if source contradicts docs, update docs first
4. **Execute** — smallest change, follow existing patterns
5. **Test** — run tests, check regressions
6. **Document** — update WORKLOG + any stale/missing docs sections

## Docs Noise — Smart Compact

Docs grow over time and become noisy. AI must manage this proactively:

**WORKLOG** — when it exceeds ~100 lines:
- Summarize entries older than 2 weeks into a single line in `MEMORY.md` → Completed Milestones
- Keep only the last 2–3 weeks of detail in WORKLOG
- Do this during the Document step, not as a separate task

**MEMORY.md** — when sections become stale:
- Remove resolved risks from Open Risks
- Archive outdated decisions to a `## Archived Decisions` section at the bottom
- Merge duplicate bug entries into a single pattern note
- Keep each section scannable in < 10 lines — if longer, consolidate

**CODE_MAP.md** — when it drifts from source:
- During Tier 2 scan, if you find the map is wrong or missing entries → fix it before continuing
- Remove entries for deleted modules; add entries for new ones discovered

**Principle**: Docs should always be shorter than source code and faster to read than scanning files. If reading docs takes longer than a Grep scan, the docs are too noisy.

## Quality

- No regressions. Security basics. No debug code in production.
- Only change what was requested.

Provider: UNIC
