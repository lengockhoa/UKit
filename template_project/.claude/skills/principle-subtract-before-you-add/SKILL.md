---
name: principle-subtract-before-you-add
description: Remove dead weight before building on top of it. Apply before adding features, files, or abstractions to an existing area.
disable-model-invocation: true
---

# Subtract Before You Add

**Why:** New code built on top of dead code inherits its confusion and doubles the surface the next reader must map. Removal first makes the addition smaller and the review easier.

- Before adding, list what in the touched area is already dead, duplicated, or bypassed.
- Delete obsolete code, comments, aliases, and re-exports in the same wave as the change that obsoletes them.
- Never keep a deprecated path "just in case" — version control is the backup.
- If the addition replaces something, the something leaves in this diff, not a later one.

**Test:** The diff's deletion count is non-trivial whenever the change replaces an existing path.
