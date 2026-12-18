# Test design: doubles, DB lane, Playwright, property tests

Detail for the `testing-quality` Hard Rules. Numbers (budgets, timeouts) live only in the "Sizes and budgets" table in `SKILL.md`.

## Test-double ladder: real > fake > stub > mock
1. **Real** collaborator when it is fast and hermetic (pure code, in-memory structure, temp dir).
2. **Fake** (working lightweight implementation: in-memory repository, `:memory:` SQLite, memory-router) when real is slow or external.
3. **Stub** (canned answers) for a boundary you must control: clock, HTTP transport, LLM.
4. **Mock** (call verification) last, only when the call itself is the behaviour (an email was sent, an event published) and only on boundaries you own.
- Assert on **state** (returned value, stored rows, rendered output), not on how many times something was called.
- Never mock the unit under test, value objects, or what you do not understand; mocks mirror the full real shape.
- **DAMP over DRY**: a test reads top to bottom without chasing helpers. Share builders/factories for data, not assertions or control flow. A little repetition is better than an obscure test.

## Medium lane: real local database (sanctioned)
Small tests use fakes. When SQL, migrations or constraints are the behaviour, a medium test may use a real local DB:
- One container (Testcontainers) or one **template database** per suite/session, created once (`beforeAll` / session fixture); never per test.
- Each test runs in a transaction/savepoint that is rolled back (SQLAlchemy `join_transaction_mode="create_savepoint"`, Django `django_db`, Prisma/knex wrapped transaction), or truncates only the tables it touched.
- DB per xdist/vitest worker (suffix by worker id). Refuse to run when the URL is not a test DB (assert in setup). Declare `// @test-size medium`.

## Playwright (large unless fully mocked)
- Web-first assertions that auto-retry: `await expect(locator).toBeVisible()`, `toHaveText`, `toHaveURL`. NEVER `waitForTimeout`, fixed sleeps, or `expect(await locator.isVisible())`.
- Locators by role/label/text (`getByRole`, `getByLabel`), `data-testid` last. Each test creates its own uniquely named data; fresh context per test; trace on first retry only for diagnosis, never as a pass.
- Tag the file `// @test-size large` and keep the count within the large budget.

## Property-based tests (pure logic)
For parsers, serializers, routers, normalizers: assert invariants (round-trip, idempotency, ordering, never throws) with fast-check (JS) or Hypothesis (Python) instead of piling example cases.
- **Pin the seed** so a failure reproduces: `fc.assert(prop, { seed: 42, numRuns: 100 })` (commit the failing seed + `path` as a regression example); Hypothesis `@settings(derandomize=True, max_examples=100)` or `@seed(...)`, keep `.hypothesis/` out of the repo.
- Keep runs small (<=100) so the file stays inside the small time budget; keep example-based tests for named edge cases.

## Staged module fixtures

A fixture that copies source modules into a temp project MUST copy the whole directory (or compute the static import closure), never a hand-picked file list: a new `import` in production then breaks only the fixture, as a silent fallback (e.g. `playbookId: null`), not a clear error. If a list is unavoidable, assert each copied entry imports cleanly in the fixture setup.
