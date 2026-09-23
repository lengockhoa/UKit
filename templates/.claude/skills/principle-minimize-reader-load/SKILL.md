---
name: principle-minimize-reader-load
description: Collapse one-caller wrappers and shrink mutable scope. Apply when structuring functions, naming, or scoping state.
disable-model-invocation: true
---

# Minimize Reader Load

**Why:** The reader's working memory is the scarcest resource in the codebase. Every indirection, wrapper, and wide mutable scope spends it on plumbing instead of meaning.

- Collapse wrappers that have exactly one caller and add no contract.
- Shrink mutable scope: const by default, narrowest lifetime, fewest places a value can change.
- Name things after what they are for, not how they are built.
- Keep related decisions adjacent; a reader should not jump three files to see one choice.
- Prefer boring, linear flow over clever control flow.

**Test:** A reader can explain what the code does after one pass, without opening callees.
