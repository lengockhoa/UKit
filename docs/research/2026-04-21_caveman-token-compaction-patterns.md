# Caveman token compaction patterns for UKit

Date: 2026-04-21

## Scope

Research target: [JuliusBrussee/caveman](https://github.com/JuliusBrussee/caveman)

Primary files reviewed:
- [README.md](https://github.com/JuliusBrussee/caveman/blob/main/README.md)
- [caveman-compress/scripts/__main__.py](https://github.com/JuliusBrussee/caveman/blob/main/caveman-compress/scripts/__main__.py)
- [caveman-compress/scripts/validate.py](https://github.com/JuliusBrussee/caveman/blob/main/caveman-compress/scripts/validate.py)
- [caveman-compress/scripts/detect.py](https://github.com/JuliusBrussee/caveman/blob/main/caveman-compress/scripts/detect.py)

## Core findings

### 1. Caveman compresses only safe zones

The strongest Caveman idea is **selective compression**, not blind summarization.

Patterns:
- hard file classification before compression
- skip or refuse sensitive / risky files
- prefer natural-language files over code/config
- preserve exact structured atoms such as headings, code fences, commands, URLs, file paths

### 2. Compression is paired with validation

Caveman does not treat compression as “best effort only”. It validates that the compressed artifact still preserves important structure, then falls back or retries targeted fixes when validation fails.

Patterns:
- compare structural anchors before/after
- verify critical markers survive
- keep backup / dry-run behavior
- avoid destructive rewrite when uncertain

### 3. Output shape matters more than fancy algorithms

A large part of the token reduction comes from:
- deduplicating repeated guidance
- collapsing verbose prose into compact structured lines
- capping repeated lists
- preserving only the most decision-relevant context

### 4. Metrics and cache make optimization visible

Compression should emit measurable savings, not just claim them.

Patterns:
- before/after token estimates
- history of compaction events
- cache of previously compacted results for repeated prompts/tasks

## UKit application decisions

### Applied directly

1. **Create live `src/core/token/` and `src/core/compact/` modules**
   - shared token estimation
   - compact block builder
   - prompt cache helpers
   - compact history recording

2. **Compress `ukit memory recall` output**
   - dedupe repeated lines
   - preserve exact file paths / commands / headings
   - cache repeated recall requests
   - write savings to `ukit/storage/cache/compact-history.json`

3. **Make Claude `PreCompact` hook actually compact live context**
   - move compaction logic into `.claude/ukit/runtime/reinject-context.mjs`
   - add prompt cache for repeated compact blocks
   - auto-pull compact previous context from shared memory using latest routed prompt
   - persist metrics into shared runtime cache

4. **Expose cache usage in `ukit status`**
   - prompt cache entries
   - cache hits
   - compaction savings remain visible

### Deliberately not copied 1:1

1. **No LLM-based file rewriting in live runtime**
   - UKit runtime needs deterministic, cheap, safe compaction
   - adding another model call to save tokens would often be counterproductive

2. **No aggressive mutation of user docs/code during runtime**
   - UKit should compact transient runtime context first
   - file-level rewrite flows can come later as an explicit maintainer command

## Recommended next phase after this landing

1. Add file-level maintainer command for safe doc compression:
   - `CLAUDE.md`
   - `.codex/README.md`
   - `docs/MEMORY.md`
   - `docs/PROJECT.md`

2. Add validation/retry lane for compressed context blocks when critical anchors disappear.

3. Extend runtime compaction to route helpers:
   - `resolve-context.mjs`
   - `verify-context.mjs`
   - `route-task.mjs`

4. Add per-source metrics in `ukit status`:
   - memory recall savings
   - precompact hook savings
   - prompt-cache hit rate by lane

## Summary

The best Caveman idea for UKit is not “compress everything”.
It is: **compress only safe natural-language context, preserve exact structured atoms, validate the result, and log measurable savings**.
