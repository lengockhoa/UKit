---
name: principle-encode-lessons-in-structure
description: Turn repeated lessons into lint rules, flags, or scripts — not more prose. Apply when the same mistake or instruction recurs.
disable-model-invocation: true
---

# Encode Lessons in Structure

**Why:** Prose instructions are re-read, re-forgotten, and re-violated. A rule encoded in a check, flag, or script enforces itself forever at zero attention cost.

- When the same correction appears twice, encode it: lint rule, test, flag, script, or template.
- Prefer a mechanism that fails loudly over documentation that advises quietly.
- Keep the prose pointer minimal — the structure is the lesson.
- Apply to process too: a repeated manual step is a script waiting to exist.

**Test:** The next occurrence of the mistake fails a check automatically instead of needing a reviewer to catch it.
