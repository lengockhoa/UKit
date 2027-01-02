---
name: testing-quality
description: Test-first (TDD) methodology with anti-pattern prevention. Use when writing or planning tests in vitest/jest/Vue/pytest (small focused files, fixture teardown, isolated data), when running a full or large test suite, when tests are slow, flaky, swap or grow in RAM (spawn, install, sleep, time budgets, memory-safe batches), and when asked to speed up or improve any project's existing test suite.
---

# Testing Quality & TDD

## Overview

High-quality code starts with high-quality tests. This skill enforces Test-Driven Development (TDD) and prevents common testing mistakes.

**Full suite rule:** run the whole suite (or any run beyond a few targeted files) with `node .claude/ukit/index/test-batches.mjs run`; only a `PASS` verdict counts. Targeted 1-3 file runs use the bare runner.

**Aggregating UVE/test output:** when the `ukit-codemode` `run` tool is listed, many run reports can be aggregated in one Code Mode program that returns every failure with its raw file and line; UVE's own evidence files and the runner's verdict are never replaced by a summary (`delegation-routing/references/code-mode.md`).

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

## Writing Memory-Safe Tests

Applies whenever a task adds or changes tests — a feature, a regression fix, a refactor that moves tests, a test review, a full-suite run or a release gate. Full rules + examples: `memory-safe-tests.md` (same folder).

1. **Plan the test layout before writing.** Note the feature, category (unit / integration / app-heavy / e2e), expected case count *including parametrize expansion*, the files you will create, and how fixtures are torn down. Budgets: see the table in "Sizes and budgets" below. Over budget → split by behaviour into focused files. Never write one 200-case file when the cases group into smaller modules. Do not split if it breaks a fixture lifecycle.
2. **Every fixture that builds something releases it.** App, server, client, DB, browser, thread, subprocess, async task: use `yield` + `try/finally` (pytest) or `afterEach`/`afterAll` (JS). Cancel background tasks, close connections, unregister the app from global registries, clear docs/OpenAPI singletons. Prefer one app per module (`scope="module"`) when tests do not mutate app state. Never give each test a uniquely named app without unregistering it.
3. **Isolate data before import.** Point data, DB, log and telemetry paths to a temp dir *before* the app module is imported. Disable schedulers, sweeps and auto-fetch. App code reads paths from config at call time, not at import. Tests never touch real project data, real auth/system DBs or shared logs.
4. **Tests stay independent.** No shared mutable state (Hard Rule 7).

## Sizes and budgets (single source of numbers)

Every other doc links here; never restate these numbers elsewhere. Size = the resources a file may use. Declare it in a header comment `// @test-size small|medium|large` (Python: `# @test-size ...`); `test-speed-audit.mjs` reports a `size-violation` when the file uses more than it declares.

| Size | Allowed resources | Category | Cases / file | Time / file (audit) | Per-test timeout |
|---|---|---|---:|---:|---:|
| small | no spawn, no fs outside a temp dir, no network, no sleep, no real clock | unit | 40 | 2 s | 1 s |
| medium | localhost, temp fs, at most 2 boundary spawns, a real local DB | integration | 20 | 10 s | 5 s |
| large | anything, but tagged | app-heavy / e2e | 10 | 30 s | 30 s |

**One size system.** `test-batches.mjs audit`, the `test-batches.mjs plan`/`run` batch planner (an app-heavy file takes 2 batch slots and the app-heavy case budget; ordering only, every file still runs) and `test-speed-audit.mjs` all read the declared header first: small = unit, medium = integration, large = app-heavy (a path under `e2e/`, `playwright/`, `cypress/`, `browser/` stays e2e). Path heuristics apply only to a file with no header, and a `config.categories` prefix wins over both. Declare the size the file honestly: a file that spawns real hook processes is medium (at most 2 boundary spawns) or large, not small. Never label a file larger just to escape a budget when its time is setup or sleeps that can be removed, convert it (`references/fast-tests.md`) and keep it small.

**Split rule.** A file over its size's case budget is split by behaviour into focused files that each stay at or under it, with the same total case count (compare `vitest list` before and after, parametrize rows included). A split file is a new file for the audit, so its parts are enforced, not legacy. Copy shared setup into each part, never loosen a budget. Then grep the repo for the old path and repoint every live reference (run-order/heavy lists, impact maps, inventories, allowlists, test-path tables); history docs may keep it.

Case counts are parametrize-expanded. Time budgets match `test-batches.mjs audit` (`TIME_BUDGETS_MS`); per-test timeouts are the runner `testTimeout` to set. Both are advisory on legacy files and enforced on new or changed files.

## Hard Rules (any stack — MUST / NEVER)

Slow, flaky tests are a writing problem. These apply to every new or changed test file in any project. Stack detail: `references/js-vue.md` (vitest/jest/Vue), `references/python-pytest.md` (pytest/unittest), `references/test-design.md` (doubles, DB lane, Playwright, property tests), `references/fast-tests.md` (conversion patterns + proof).

1. **Pyramid.** MUST prove each behaviour at the lowest layer that can show it: pure unit > in-process integration > real process/browser. A boundary e2e (real process, real stdio/HTTP) is <=2 per command/route and named as such. NEVER prove logic only through e2e.
2. **In-process over subprocess.** MUST call the function/handler/ASGI app/Vue component directly with explicit args. NEVER `spawn`/`subprocess`/`os.system` inside loops, `each`/`parametrize` or per-test setup (a spawn costs 100-1000 ms; an install seconds).
3. **Shared immutable fixtures.** Expensive setup (install, template copy, `git init`, DB schema, app build) runs once per file/module/session, then is reused read-only or copied. NEVER rebuild it per test. A fixture that mutates is function-scoped and cheap.
4. **No real waits.** MUST use fake timers/frozen clocks or wait on a condition/event with a hard deadline (5-10 ms poll). NEVER `sleep`/`time.sleep`/`Atomics.wait`/`setTimeout` as synchronization; no unbounded polling. A negative check ("nothing happened") uses an injected short window or fake clock.
5. **No uncontrolled network or shared services.** MUST stub the transport (msw / `vi.stubGlobal('fetch')` / `responses`/`respx`/`requests_mock`) and LLM/queue/third-party clients at the boundary. NEVER let a test reach a real remote host, real credentials or a real shared/dev/prod DB. Small tests: no network or DB at all. Medium tests may use localhost and a real local DB through the sanctioned lane in `references/test-design.md` (container or template per suite, rollback per test). Block sockets in conftest/setup when the stack allows.
6. **Determinism.** MUST seed randomness (`random.seed`, `faker.seed_instance`, mocked `Math.random`/uuid), freeze time (`vi.setSystemTime`, `freezegun`/`time-machine`), and sort unordered output before asserting. NEVER depend on wall clock, locale, timezone, hash order, dict/set order or machine speed.
7. **Isolation without global mutation.** MUST pass env/paths/options explicitly, or use scoped helpers (`vi.stubEnv`+`unstubAllEnvs`, `monkeypatch`, `tmp_path`, `mkdtemp`) that restore automatically. NEVER assign `process.env`/`os.environ`/`chdir`/`sys.path`/module globals without restore; NEVER write outside a temp dir. Each test passes alone, in any order, and under parallel workers.
8. **Budgets.** Case, time and per-test timeout limits come from the one table in "Sizes and budgets"; split by behaviour, never drop coverage. Per-file time budgets only **ratchet down**: lowering is free, raising needs a recorded reason.
9. **Flaky policy.** A flaky test is a bug: reproduce (loop it, vary order/time/seed), fix the root cause. If it cannot be fixed now: quarantine with a named owner, a reason and an expiry date, in a visible list that CI reports. NEVER add silent retries, `--reruns`, `retry:`/`jest.retryTimes`, widened sleeps or sleeps-as-fix. Expired quarantine = fix or delete with a recorded reason.
10. **Assertions that bite.** MUST assert on results/side effects, not on mock calls alone; every test has a failing mode (mutation-check changed behaviour). NEVER weaken, delete, skip or `xfail` a test to gain speed, RAM or green. Doubles: real > fake > stub > mock; assert on state; mock only boundaries you own; DAMP over DRY (ladder, examples: `references/test-design.md`).
11. **Components and factories.** Vue/Testing Library: `mount` by default; stub only problem children (network, heavy deps); query by role/label/text, not class or `wrapper.vm`; `await trigger(...)` / `await flushPromises()` / `await nextTick()`; Pinia/router via real test instances (`references/js-vue.md`). Playwright: web-first assertions (`await expect(locator).toBeVisible()`), never `waitForTimeout`. Pure logic (parsers, serializers, routers): add property-based tests with a pinned seed (`references/test-design.md`). Factories/builders with defaults over copy-pasted literals.

Check your work: `node .claude/ukit/index/test-batches.mjs audit --changed` (new-file budgets, teardown, real-sleep/per-test-install/spawn-in-loop, time ratchet). Legacy files are reported, never rewritten, deleted or excluded. Scan any project (JS/TS + Python, read-only): `node .claude/ukit/index/test-speed-audit.mjs --root <dir> [--timing <report>]`.

## Improve an existing project's test suite

Triggered by "speed up / fix slow / flaky tests", "audit the tests", or onboarding a project with tests. Full procedure with per-framework commands: `references/improve-suite.md`.

1. **Measure** per-file and per-test durations (`vitest --reporter=json`, `jest --json`, `pytest --durations=0 --junitxml=...`); record the baseline median of 3.
2. **Inventory** anti-patterns: `test-speed-audit.mjs --root <dir> --timing <report>`.
3. **Rank** by estimated seconds saved; take the top files first (usually top 20 files = ~half the time).
4. **Convert in waves** (3-5 files): same case count or higher, each old assertion mapped to a new one, mutation check, before/after median of 3, one boundary e2e kept.
5. **Lock** with case/time budgets and a ratchet (`audit --changed`, CI time budget); re-run the audit after each wave.
Hard Rule 10 holds, and no file is excluded. A project with no tests: add tests only through the TDD cycle for the behaviour touched, not a bulk generation.

## Review checklist for new/changed tests

Used by `code-review` on test diffs and by you before finishing. Checklist: `references/review-checklist.md`. Any MUST/NEVER rule above that is violated without a recorded exception is a finding (P1 for network, real data, global mutation without restore, silent retry, deleted/weakened assertion; P2 for the rest).

## Memory-Safe Full Suite

When the whole suite must run (release gate, "run all tests", large suites, or any suite that has swapped or grown in RAM):

```
node .claude/ukit/index/test-batches.mjs run --guard <real-data-dir>
```

- Runs **sequentially in small batches, one fresh process per batch**, so the OS gets RAM back after each batch. Do not add parallel workers (`-n`, `--maxWorkers`) as a memory fix — workers multiply RAM.
- **Every file always runs.** The RAM threshold only flags heavy batches/files (MB) in the report. It never skips or kills tests. If free RAM is critically low, the runner waits a bounded time and then stops as `INCOMPLETE`. It never reports green with batches left.
- The aggregated report gives total time, max batch RSS, pass/fail/skip/xfail/error totals, every failed id, unaccounted ids, heavy files and isolation findings. Exit codes: `0 PASS · 1 FAIL · 2 INCOMPLETE · 3 UNSAFE`. Only `PASS` satisfies a release gate.
- **Fail-first dev loop (order only, every file still runs once):** order = last-run failures, NEW test files, `--focus`/`UKIT_TEST_FOCUS` areas, changed tests, then their directory (module) mates. Loop: new tests first → on a failure run that module (`--focus <module dir> --fail-fast`) → fix → rerun the failing module → rerun the new-test area → full run without `--fail-fast` = confirmation pass (a fail-fast stop is always `FAIL`; the release gate always runs everything).
- Suspected leak → `detect-leaks --file <heavy file>` for in-process growth evidence, plus `--resource-warnings` to surface unclosed DB connections. Fix the fixture teardown; smaller batches alone do not fix a per-test leak.
- `OVERSIZED` lines list files whose collected (parametrize-expanded) count exceeds the category budget — report them; do not rewrite legacy files. Legacy pytest file too big for one batch → `run --split-oversized` runs its ids in bounded chunks (every id still accounted once).
- `INFRA` lines are batches that died (timeout, SIGKILL/OOM, signal, no report). They are never assertion failures and never PASS; a killed **single-file** batch means smaller batches cannot help — investigate that file's memory.
- After the work: delete probe scripts, temp logs and superseded run logs, and remove tools you tried and abandoned (for example xdist). Nothing left over.

Hard Rule 10 holds here too: never skip, deselect or `xfail`. Never loosen trust/permission settings to make tests pass.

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
- [ ] New test files within the case budget (or a recorded exception); app/client fixtures torn down
- [ ] Test paths/env isolated before app import; no real data touched
- [ ] Hard Rules above hold: no per-test spawn/install/git init, no real sleeps, no network, seeded/frozen, env restored (`references/review-checklist.md`)
- [ ] Full-suite claims backed by a `test-batches.mjs run` verdict of `PASS` (not "the last batch passed")
