---
name: principle-foundational-thinking
description: Pick core types and data structures before writing logic. Apply at the start of any non-trivial implementation or refactor.
disable-model-invocation: true
---

# Foundational Thinking

**Why:** Logic written before the data shape is chosen gets rewritten when the shape arrives. The structure is the program; the code is just its traversal.

- Name the data shape and its organizing structure before writing any logic.
- Choose types that make invalid states unrepresentable where the host language allows.
- Derive functions from the shape — if a function fights the structure, the structure is wrong.
- State the done condition as a checkable predicate before implementing.
- Reuse the established analog's shape unless you can name why it does not fit.

**Test:** Before the first function is written, you can say in one sentence what the core data looks like.
