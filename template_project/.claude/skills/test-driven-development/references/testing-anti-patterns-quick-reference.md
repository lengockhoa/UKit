# Testing Anti-Patterns — Quick Reference

Compact restatement of the five anti-patterns in `testing-anti-patterns.md`. Read the full anti-pattern sections first for the violation/fix code examples; this table is for quick lookup during a session.

## Quick Reference

| Anti-Pattern | Fix |
|--------------|-----|
| Assert on mock elements | Test real component or unmock it |
| Test-only methods in production | Move to test utilities |
| Mock without understanding | Understand dependencies first, mock minimally |
| Incomplete mocks | Mirror real API completely |
| Tests as afterthought | TDD - tests first |
| Over-complex mocks | Consider integration tests |
