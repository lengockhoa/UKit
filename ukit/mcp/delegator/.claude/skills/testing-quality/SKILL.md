---
name: testing-quality
description: Quality-driven testing methodology combining Test-Driven Development (TDD) principles with common anti-pattern prevention - enforces test-first implementation and clean, reliable test practices
---

# Testing Quality & TDD

## Overview

High-quality code starts with high-quality tests. This skill enforces Test-Driven Development (TDD) and prevents common testing mistakes.

**Core principle:** If you didn't watch the test fail, you don't know if it tests the right thing.

**The Iron Law:**
```
NO PRODUCTION CODE WITHOUT A FAILING TEST FIRST
```

## The TDD Cycle (Red-Green-Refactor)

You must follow this cycle for:
- New features
- Bug fixes
- Refactoring behavior

### 1. RED - Write Failing Test

Write one minimal test showing what *should* happen.
- Clear name describing behavior
- Tests real code (mocks only if unavoidable)
- One behavior per test

**Verify RED:** Run the test. It MUST fail for the expected reason (missing feature/bug), not a typo.

### 2. GREEN - Minimal Code

Write the simplest code to pass the test.
- Just enough to pass
- Don't add extra features "while you're there"
- Don't over-engineer

**Verify GREEN:** Run the test. It MUST pass. All other tests must still pass.

### 3. REFACTOR - Clean Up

After green only:
- Remove duplication
- Improve names
- Extract helpers

**Verify:** Tests must stay green.

## Common Anti-Patterns (Avoid These)

### 1. Testing Mock Behavior
**Bad:** Asserting that a mock was called or exists.
**Good:** Asserting on the *result* or *side effect* of the code using the mock.
**Fix:** Test real component behavior or unmock it.

### 2. Test-Only Methods in Production
**Bad:** Adding `destroy()` or `reset()` methods to production classes just for tests.
**Good:** Use test utilities or clean up via public API.
**Fix:** Move test helpers to `test/utils/`.

### 3. Mocking Without Understanding
**Bad:** Mocking a dependency you don't understand, leading to tests that pass but code that fails in integration.
**Good:** Understand the real dependency first. Use integration tests if mocks get too complex.
**Fix:** Verify behavior with real implementation before mocking.

### 4. Incomplete Mocks
**Bad:** Mocking only the fields you think you need (`{ data: {} }` vs full response).
**Good:** Mirror real API completeness.
**Fix:** Include all documented fields in mocks.

### 5. Integration Tests as Afterthought
**Bad:** "Code complete, now I'll write tests."
**Good:** TDD cycle includes integration tests.
**Fix:** Write failing integration test first.

## Quick Reference

| Quality | Good | Bad |
|---------|------|-----|
| **Minimal** | One thing. "and" in name? Split it. | `test('validates email and domain and whitespace')` |
| **Clear** | Name describes behavior | `test('test1')` |
| **Shows intent** | Demonstrates desired API | Obscures what code should do |

## Verification Checklist

Before marking work complete:
- [ ] Every new function/method has a test
- [ ] Watched each test fail before implementing
- [ ] Each test failed for expected reason
- [ ] Wrote minimal code to pass each test
- [ ] All tests pass (green)
- [ ] No test-only methods in production code
- [ ] Mocks mirror real API structure
