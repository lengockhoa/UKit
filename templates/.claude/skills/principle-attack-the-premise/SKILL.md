---
name: principle-attack-the-premise
description: When two or more fixes sharing one premise have failed, question the premise instead of attempting a third fix. Apply during debugging and repeated-failure loops.
disable-model-invocation: true
---

# Attack the Premise

**Why:** Repeated failures on the same approach usually mean the shared assumption is wrong, not that the attempts were unlucky. A third fix on a false premise is a third failure.

- Track what every failed fix assumed; the common assumption is the suspect.
- After two failures sharing a premise, stop fixing and test the premise directly.
- Reproduce the premise's prediction in isolation before building on it again.
- Escalate with the premise named, not just "it still fails."

**Test:** If two fixes failed and both assumed X, the next action verifies X — not a third fix.
