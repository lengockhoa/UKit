---
name: docs-quality
description: Project-local documentation quality workflow for README/docs updates, source-vs-doc drift cleanup, durable handoff notes, and keeping PROJECT/MEMORY/WORKLOG/CODE_MAP aligned with real code. Use when documentation must stay useful, current, and grounded in source.
---

# Docs Quality

## Overview

Documentation should help the next AI or teammate act faster, not create a second fake codebase.

**Core rule:** source code is truth, and the code index is the fastest map to that truth.

Use this skill to keep project docs:
- aligned with real source
- concise and durable
- useful for future sessions
- consistent with UKit's install-first workflow

## First Principles

### 1. Source + index before prose

Before updating docs:
- verify the current behavior in source
- use the project index to find the right files/modules quickly
- do not preserve stale statements just because they were already written

If docs and source disagree:
- **source wins**
- update or remove the stale doc text immediately

### 2. Human workflow stays simple

For normal teammates, do **not** turn docs into a list of UKit subcommands.

The remembered command is still:

> `ukit install`

If a repo needs refresh/setup repair, default human guidance is:
- rerun `ukit install`

Maintainer-only index/debug commands may exist, but they should stay behind the scenes.

### 3. Durable notes only

Docs should capture:
- architecture that matters
- constraints AI must not violate
- bug patterns/root causes worth remembering
- navigation paths that save future time

Docs should **not** become:
- a raw session dump
- speculative TODO spam
- duplicated code comments
- contradictory layers of old and new instructions

## Use This Skill For

- update README / docs after code changes
- fix source-vs-doc drift
- improve `docs/PROJECT.md`, `docs/MEMORY.md`, `docs/STATUS.md`, `docs/TASKS.md`, `docs/WORKLOG.md`, `docs/CODE_MAP.md`
- prepare durable handoff notes
- tighten or remove stale setup instructions
- document newly discovered module boundaries, dangerous areas, or bug patterns

## Update Order

### 1. Reconfirm the truth from source

For non-trivial docs work:
- open the primary source files first
- open 1-2 related files/tests if wording depends on shared behavior
- if AI navigation matters, confirm index artifacts are current before writing summaries

### 2. Update only the right document

#### `docs/PROJECT.md`
Use for:
- architecture overview
- key modules
- data flow
- business/domain constraints
- dangerous areas

Do **not** put session chatter here.

#### `docs/MEMORY.md`
Use for durable knowledge:
- architecture decisions
- active constraints
- known bugs + root causes
- open risks
- milestones

Prefer short entries that future sessions can scan in seconds.

#### `docs/STATUS.md`
Use for compact current state:
- current focus / active work
- live debug threads, blockers, and verification status
- next candidates for open-ended continuation

Do **not** treat it as source truth or duplicate full session history here.

#### `docs/TASKS.md`
Use for:
- local AI task queue items the human or an AI may hand to another AI/agent later
- `Inbox` ideas that still need acceptance/verification details
- `Ready for AI` tasks that are specific enough to implement without scanning the whole repo

Default cleanup when reading/updating it:
- remove exact duplicates
- prune `Done Recently` to 10 compact lines
- move stale/vague/blocked tasks to `Deferred / Needs Human Review`
- only delete unfinished human-authored tasks when explicitly asked and clearly obsolete/duplicated

Do **not** treat it as a roadmap, project history, or source truth. It is local working state.

#### `docs/WORKLOG.md`
Use for session-level execution history:
- what changed
- which files changed
- what verification ran
- outcome/blockers

Keep it factual and compact.

#### `docs/CODE_MAP.md`
Use for navigation:
- module ownership
- important files to open first
- data flow hotspots
- test coverage notes
- dangerous/fragile areas

This is especially valuable because fast AI navigation depends on finding the right files early.

### 3. Remove drift, do not stack drift

When a statement is outdated:
- replace it if the concept still matters
- delete it if it no longer helps

Do not leave both old and new guidance in place.

## UKit-Specific Guidance

When updating docs for **UKit itself**:
- keep reinforcing that teams should only need `ukit install`
- keep index/source-code navigation as a first-class capability
- absorb maintainer complexity into UKit instead of teaching more commands to contributors
- document install/refresh behavior from the teammate perspective, not maintainer internals first

## Pairing Guidance

- For stale workspace / reinstall / cleanup issues → pair with `.claude/skills/repo-maintenance/SKILL.md`
- For correctness review of doc-backed claims → pair with `.claude/skills/code-review/SKILL.md`
- For implementation work that changed behavior → pair with `.claude/skills/delivery/SKILL.md`
- Whole-project technical documentation, portable export for another AI, versioned snapshots, comparison or drift validation of such a document → use `.claude/skills/project-intelligence/SKILL.md` instead

## Rules

- source is always truth
- index-backed file discovery matters for doc quality
- prefer the smallest accurate doc delta
- name concrete files/modules when useful
- record durable knowledge, not temporary noise
- if a code change affects behavior, setup, or navigation, update docs in the same task
