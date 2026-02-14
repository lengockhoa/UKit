---
description: "Write or update unit tests for specified code"
---

Read `docs/MEMORY.md` and `docs/PROJECT.md` first.

## Test Writing Rules
1. Detect the project's test framework and conventions from existing tests.
2. Follow existing test file naming and location patterns.
3. Write tests that verify real behavior — not mock behavior.
4. Cover: happy path, edge cases, error cases.
5. Keep tests independent — no shared mutable state between tests.

## Process
1. Read the code to be tested — understand inputs, outputs, and side effects.
2. Identify existing test files for patterns to follow.
3. Write focused test cases with clear names describing expected behavior.
4. Run the tests and confirm they pass.
5. If a test fails, fix the test or report a bug in the source code.

## Rules
- Do not add test-only methods to production code.
- Do not mock what you don't understand.
- Prefer real dependencies over mocks when practical.
- Every test must fail if the behavior it tests is broken.

Test target: $ARGUMENTS
