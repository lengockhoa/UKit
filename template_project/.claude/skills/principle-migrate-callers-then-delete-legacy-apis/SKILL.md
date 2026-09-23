---
name: principle-migrate-callers-then-delete-legacy-apis
description: Migrate every caller, then delete the old API in the same wave. Apply when renaming, replacing, or removing any shared interface.
disable-model-invocation: true
---

# Migrate Callers, Then Delete

**Why:** A new API beside the old one is two conventions, and the codebase keeps both forever. Clean cutover is the only cutover that finishes.

- Migrate every caller to the new interface before the change is considered done.
- Delete the old API, its shims, aliases, and re-exports in the same wave — not "later."
- No compatibility layers unless the user explicitly asked for a deprecation window.
- Search for callers by symbol and by string; dynamic references hide from both.

**Test:** After the change, the old name returns zero hits in a repo-wide search.
