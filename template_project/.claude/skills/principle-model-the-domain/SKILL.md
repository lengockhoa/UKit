---
name: principle-model-the-domain
description: Encode domain rules in structure rather than scattered conditionals. Apply when the same business rule appears in more than one place.
disable-model-invocation: true
---

# Model the Domain

**Why:** A rule expressed as scattered if-checks drifts: each copy is updated on a different schedule and they diverge silently. Structure cannot diverge — it is checked once, everywhere.

- Encode domain invariants in types, enums, and data structures, not in repeated conditionals.
- When the same predicate appears twice, the domain is asking for a named concept — create it.
- Push rules to the edges: validate once at the boundary, then trust the structure inside.
- Name domain concepts with domain vocabulary, not implementation vocabulary.

**Test:** Changing a domain rule touches one definition, not a grep across the codebase.
