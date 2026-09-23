---
name: principle-boundary-discipline
description: Guards at boundaries, pure functions inside. Apply when handling external input, I/O, or untrusted data.
disable-model-invocation: true
---

# Boundary Discipline

**Why:** Validation scattered through the interior means every function distrusts its input and none can be reasoned about alone. Check once at the edge; keep the inside pure.

- Validate, parse, and normalize at the system boundary — never deeper.
- Inside the boundary, functions assume well-formed input and stay pure where possible.
- Errors from outside become typed/domain errors at the boundary, not deep in logic.
- Never let raw external shapes leak past the first layer.

**Test:** Interior functions contain no defensive checks for malformed external input — the boundary already guaranteed shape.
