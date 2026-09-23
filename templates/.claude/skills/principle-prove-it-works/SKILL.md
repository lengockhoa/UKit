---
name: principle-prove-it-works
description: Verify the real artifact, not a proxy, self-report, or "it compiles". Apply before claiming any work is done.
disable-model-invocation: true
---

# Prove It Works

**Why:** "It compiles" proves the syntax parses; self-report proves nothing. Only the real artifact exercised on the real surface demonstrates the change works.

- Run the actual thing: the command, the page, the endpoint — not a stand-in.
- For a bug fix, the original reproduction must now pass on the same surface.
- "Inconclusive" and wrong-surface verification are not passes.
- Evidence is observed output, not reasoning about output.

**Canonical workflow:** `verification-before-completion` — this leaf is the trigger; that skill is the procedure. Read it before claiming completion.

**Test:** The final report pastes the command and its real output, not a summary of what should have happened.
