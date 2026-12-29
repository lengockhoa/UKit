---
name: principle-test-behavior-not-implementation
description: Assert what consumers observe, not how the code is wired. Apply when writing or changing any test.
disable-model-invocation: true
---

# Test Behavior, Not Implementation

**Why:** Tests that assert internals break on every refactor and pass on every real bug. A test earns its place only if a plausible bug would fail it.

- Assert observable contract: output, state, errors — never wiring, field copies, or mock echoes.
- A test that passes when every imported function returns undefined is testing nothing.
- Never add test-only methods to production code to make a test easier.
- Delete tests that pin wording, defaults, or implementation details — do not re-pin them.

**Workflow:** `testing-quality`. If `.claude/skills/test-driven-development/` exists in this project, follow it instead (see its `references/testing-anti-patterns.md`).

**Test:** If the test would still pass when every imported function returns `undefined`, rewrite the assertion or delete the test.
