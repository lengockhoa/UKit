---
description: "Viết hoặc cập nhật unit tests cho code. Triggers: test, unit test, spec, coverage, write tests, add tests, viết test, thêm test, kiểm thử, bổ sung test, tạo test, test coverage, cần test cho, muốn test"
---

## Quick Check

**Does the target already have tests?** → Read existing tests first. Match framework and style.

## Workflow

1. **Understand** — Read the target code. For non-trivial modules, read `docs/MEMORY.md` for known constraints and past decisions.
2. **Scan existing tests** — Find related test files. Reuse helpers, fixtures, patterns already in place.
3. **Write tests** — Cover: happy path, edge cases, error cases. Verify real behavior, not mock behavior.
4. **Run & confirm** — Tests must pass independently. No relying on external state or order.
5. **Document** — If tests reveal new constraints or coverage gaps worth remembering, append to `docs/WORKLOG.md`.

## Rules

- Follow existing test framework and conventions — don't introduce a new runner.
- Tests must be independent and deterministic.
- Don't add test-only methods to production code.
- Mock only external dependencies (network, DB, filesystem) — not internal logic.

Test target: $ARGUMENTS
