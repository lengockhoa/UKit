---
name: repo-maintenance
description: Project-local maintenance workflow for stale workspace refresh, UKit reinstall guidance, index freshness, docs drift cleanup, safe legacy cleanup, and adapter/workspace hygiene. Use when the repo feels stale, inconsistent, partially broken, or needs safe upkeep.
---

# Repo Maintenance

## Overview

This skill handles **project-local workspace upkeep**.

It is for:
- stale workspace symptoms
- drift between docs/source/index
- refresh/setup hygiene
- safe cleanup of old UKit artifacts

It is **not** for whole-computer file organization.

## First Principle

For normal teammates, the first and default fix remains:

> rerun **`ukit install`**

Do not turn maintenance into a long list of UKit commands unless you are explicitly doing maintainer/debug work.

## Use This Skill For

- “workspace seems stale”
- “why is AI missing context?”
- “refresh the repo setup”
- “check UKit install health”
- “clean up old UKit leftovers safely”
- “index cache seems outdated”
- “docs/source drift”
- “adapter config looks broken”

## Maintenance Order

### 1. Prefer the safe default

If the issue sounds like stale setup, missing files, or old instructions:
- recommend rerunning `ukit install`

### 2. Check index freshness

If AI navigation or file discovery is weak:
- verify `.cache/index` exists
- check whether index artifacts are stale
- refresh index before broad debugging

### 3. Check docs drift

If docs disagree with code:
- source wins
- update docs to match source
- keep `docs/MEMORY.md` and `docs/WORKLOG.md` current
- use `.claude/skills/docs-quality/SKILL.md` when present for the actual doc update pass

### 4. Check workspace hygiene

Look for:
- missing `.claude/` / `.codex/` / adapter files expected by install
- stale legacy files from old layouts
- broken symlinks
- missing generated index helpers

### 5. Cleanup carefully

For cleanup work:
- prefer safe, targeted cleanup
- avoid deleting user-owned directories
- do not run destructive cleanup just because a path “looks old”

## UKit-Specific Guidance

When maintaining UKit-installed repos:

- `ukit install` is the primary repair path
- index freshness matters because code navigation depends on it
- legacy cleanup is only safe when reinstall context is clear
- adapter links/config should stay aligned with canonical `.claude/skills/`
- if install metadata is missing, be conservative

## Pairing Guidance

- For config/path safety → pair with `.claude/skills/discover-security/SKILL.md`
- For codebase drift or bugs → pair with `.claude/skills/debugging-toolkit/SKILL.md`
- For docs drift → pair with `.claude/skills/docs-quality/SKILL.md`

## Rules

- prefer reinstall/refresh over manual poking when safe
- prefer structural fixes over one-off cleanup
- do not delete ambiguous files without strong evidence
- preserve team simplicity: maintainer complexity should stay behind `ukit install`
