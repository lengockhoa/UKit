---
name: principle-fix-root-causes
description: Reproduce first; fix the mechanism, not the symptom. No nil-guards that silence crashes. Apply to every bug fix.
disable-model-invocation: true
---

# Fix Root Causes

**Why:** A guard that silences a crash hides the bug and moves the failure somewhere harder to find. Fixing the mechanism kills the whole class; fixing the symptom rents it.

- Reproduce the failure before touching code — no repro, no fix.
- Trace back to the original trigger, not the nearest crash site.
- Never add a nil-check, try/catch, or default that masks the mechanism.
- The smallest fix that kills the mechanism ships; belt-and-suspenders does not.

**Workflow:** `debugging-toolkit`. If `.claude/skills/systematic-debugging/` exists in this project, follow it instead (incl. its `references/root-cause-tracing.md`).

**Test:** Removing the fix makes the original reproduction fail again — the fix addresses the cause, not a coincidence.
