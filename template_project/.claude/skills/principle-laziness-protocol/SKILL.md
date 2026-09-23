---
name: principle-laziness-protocol
description: Bias toward deletion and the smallest change that solves the problem. Apply when refactoring, evaluating diff size, or tempted to add abstractions.
disable-model-invocation: true
---

# Laziness Protocol

**Why:** Every line added is a line that must be read, tested, and maintained forever. The cheapest correct change is the one that adds the least code — and the best change often removes code instead.

- Solve the stated problem with the smallest diff that satisfies it.
- Prefer deleting dead weight over adding a parallel structure.
- Refuse abstractions with one caller, options nobody asked for, and "might need it" hooks.
- When two fixes are possible, pick the one that shrinks the codebase.
- Scope creep is still creep when you wrote it yourself — do the task, not the adjacent task.

**Test:** If the diff is larger than the problem statement justifies, cut until it isn't.
