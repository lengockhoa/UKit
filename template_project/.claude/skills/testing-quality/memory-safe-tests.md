# Memory-Safe Tests — reference

Read on demand from `SKILL.md`. Origin: a Python/Sanic backend (~790 files, ~10k tests) where one pytest
process grew to ~5 GB RSS and swapped for hours; `pytest-xdist -n4` was worse (4 × 1.2–1.9 GB). Batches near
750 MB ran ~0.16 s/test, batches near 2.4 GB ran 0.66–1.2 s/test. The leak was per **test**, not per file, so
smaller files alone did not fix it. Those numbers are that project's incident evidence, not UKit benchmarks.

## 1. Plan the test layout before writing (lightweight)

Before creating or substantially changing tests, write a 3–6 line plan in your working notes:

```
feature: <name>   category: unit | integration | app-heavy | e2e
cases: ~<N incl. parametrize expansion>  → files: <file A (cases)>, <file B (cases)>
fixtures: <what is built, scope, how it is torn down>
isolation: <temp dirs / env set before app import; background jobs disabled>
```

Starting case budgets (defaults, override in `.ukit/storage/test-batches.json` → `budgets`). Time and timeout budgets per size, and the single source of all numbers: the "Sizes and budgets" table in `SKILL.md` (this table is the batch planner's view of the same case budgets).

| Category | max cases / file | max cases / batch |
|---|---:|---:|
| unit | 40 | 100 |
| integration | 20 | 40 |
| app-heavy (builds an app/server/client) | 10 | 20 |
| e2e (browser/full stack) | 10 | 10 |

- Count **expanded** cases: `parametrize([...30 items])` is 30 cases, not 1.
- Split by feature/behaviour (`test_orders_create.py`, `test_orders_refund.py`), never by arbitrary halves.
- Do not split when it would break a module-scoped fixture's lifecycle or scatter one behaviour across files.
- A justified exception goes in config: `"exceptions": { "<test file>": "<reason>" }`.

## 2. Fixture lifecycle rules

Any fixture that creates an app, server, client, DB connection/pool, browser, worker, thread, subprocess or
async task MUST release it, including on failure and partial setup:

**pytest**
```python
@pytest.fixture(scope="module")          # one app per module when tests do not mutate app state
def app(tmp_path_factory):
    app = create_app(config={"DATA_DIR": tmp_path_factory.mktemp("data"), "SCHEDULER": False})
    try:
        yield app
    finally:
        for task in list(getattr(app, "background_tasks", [])):   # framework-specific task handles
            task.cancel()
        app.ctx.db.close()
        Sanic._app_registry.pop(app.name, None)   # global app registry (Sanic); clear other singletons too
        openapi_registry.clear()                  # docs/OpenAPI singletons that accumulate per app
        gc.collect()
```
- Module-level blueprints/routers that remember every app they were attached to: build them inside a
  factory, or detach/reset them in teardown.
- Unique app names per test (`Sanic(f"app_{uuid}")`) are a leak signal — every name stays registered.
- Use `request.addfinalizer` or `try/finally` when setup has several steps, so partial setup is cleaned.

**vitest / jest**
```js
let server;
beforeAll(async () => { server = await buildApp({ dataDir: tmpDir }); await server.listen({ port: 0 }); });
afterAll(async () => { await server?.close(); });   // also clearInterval, await pool.end(), browser.close()
```
- `vi.useFakeTimers()` must be paired with `vi.useRealTimers()`; timers need `clearInterval`/`unref`.

Do not promote every fixture to module/session scope — only when reuse cannot leak state between tests.
Every test must still pass alone and in any order.

## 3. Test data safety (mandatory)

- Set the test environment **before the app module is imported** (top of `conftest.py`, vitest
  `setupFiles`/`globalSetup`): data, DB, log, cache, upload and telemetry paths → a temp dir.
- App code reads paths from config **at call time**. A module-level `DATA_DIR = os.environ[...]` captured at
  import silently points tests at real data; refactor it to read from app config.
- Disable schedulers, sweeps, auto-fetch, polling and startup migrations unless the test is about them.
- Never point tests at the real project data dir, real auth/system DB or the shared log file.
- Prove it: run the suite with `--guard <real data dir>` (repeatable). Any change there makes the run `UNSAFE`.

## 4. Running the full suite: `test-batches.mjs`

```
node .claude/ukit/index/test-batches.mjs plan                 # inventory + batches, runs nothing
node .claude/ukit/index/test-batches.mjs run --guard data     # full suite, sequential fresh-process batches
node .claude/ukit/index/test-batches.mjs audit [--changed]    # design-time budgets + fixture teardown + real paths
node .claude/ukit/index/test-batches.mjs detect-leaks --file <heavy test file>
```
Options: `--framework pytest|vitest|jest`, `--batch-files N` (default 10), `--batch-size <cases>`,
`--heavy-mb N` (flag only, default 1024), `--critical-free-mb N` (default 200), `--timeout-ms N`,
`--resource-warnings` (pytest `-W error::ResourceWarning`), `--split-oversized` (pytest only, see below),
`--python <path>`, `--out <dir>`, `--json`,
`-- <framework args>`. Project defaults: `.ukit/storage/test-batches.json`. Two project rules live there: `"mandatory": ["tests/smoke/**"]` (always selected by `--changed`) and `"requires": {"env": ["DATABASE_URL", "TZ=UTC"], "services": ["127.0.0.1:5432"]}` (checked first; if one does not hold the run is INCOMPLETE and starts no test). `"autoCalibrate": true` (off by default) lets a green `run --changed` calibrate the selection in the background, so later runs skip proven work.

Guarantees:
- Native discovery (pytest `--collect-only` node ids, `vitest list`, `jest --listTests`); batches are whole
  files sorted deterministically; no name-regex filtering. One batch at a time unless the project sets
  `"parallelBatches": N`, one fresh process each, no parallel workers added; leftover child processes of a batch are reaped before the next one.
- Every file runs. RAM thresholds only **flag** heavy batches; they never skip, filter or kill tests.
- Low memory before a batch → bounded wait (2 min), then the run stops as `INCOMPLETE` (never green).
- Verdicts / exit codes: `PASS` 0 · `FAIL` 1 (test failures/errors, file import errors) · `INCOMPLETE` 2
  (crash, timeout, collection error, unaccounted ids, deferred batches) · `UNSAFE` 3 (guarded path changed).
  `PASS` requires every discovered id (pytest/vitest) or file (jest) reported by a completed batch.
- Report: `.ukit/storage/test-batches/runs/<run>/summary.json` + `manifest.json` + per-batch `output.log`
  and `batch.json` (duration, ms/test, peak RSS + its source). Only the newest 5 runs are kept; temp files
  and the injected plugin are removed after every run.
- Peak RSS: macOS `/usr/bin/time -l` (bytes), Linux `/usr/bin/time -v` (KiB), else pytest `ru_maxrss`
  in-process; Windows without these → `unknown`, never 0. A multi-file batch peak is never attributed to one
  file; single-file batches are stored in `history.json` and later plans run measured-heavy files solo.
- Each batch gets `UKIT_TEST_TMPDIR` (removed afterwards) — conftest/setup files may use it as the root for
  data/log/DB paths.

Oversized files and infrastructure failures:
- `plan`/`run` report **OVERSIZED** files: collected ids (parametrize expanded) above the file's category
  budget, biggest first; `exceptions` in the project config annotate accepted ones. Report only — never
  rewrite, delete or exclude legacy tests to clear it.
- `--split-oversized` (or `"splitOversized": true`, pytest only — the adapter selects single node ids) runs
  each oversized file as consecutive id chunks within the batch budget, in fresh processes. The plan is
  checked so every id lands in exactly one batch. Module/session fixtures re-run once per chunk. Use it for
  legacy files; new files are split by behaviour instead.
- A batch that dies is classified in `infraFailures` (`timeout`, `killed-resource-exhaustion-suspected`
  for SIGKILL/137, `killed-by-signal-unknown`, `killed-SIG*`, `no-report`, `runner-crash`, `spawn-error`)
  and the verdict is `INCOMPLETE` with the lost ids listed — never counted as assertion failures, never
  PASS. A killed single-file batch carries a note: smaller batches cannot fix it; diagnose that file
  (`detect-leaks`, fixture teardown) instead of skipping it.

Release gates and "run the whole suite" requests use `run`. Targeted checks while coding still run the one
relevant test file directly — no batching needed for that.

## 5. Leak diagnosis

`detect-leaks --file <f>` runs the file **twice in one process** (pytest `--keep-duplicates`) or samples
heap every 250 ms (vitest/jest) and classifies `warmup-then-flat` / `some-growth-recheck` /
`likely-unbounded-growth`. It also lists threads/child processes alive at session end and
`ResourceWarning`s. It is evidence, not a root cause: confirm with `tracemalloc` snapshots (Python) or
`--expose-gc` heap snapshots (Node) before changing code. Comparing the peak RSS of two fresh processes does
not prove a leak.

## 6. Other frameworks — adapter contract

Built in: Vitest, Jest, pytest, Cargo, Go, JUnit (Maven or Gradle, machine-readable reports) and Playwright Test.
For any other framework:

Add an adapter object to `test-batches-adapters.mjs` exposing `discover`, `batchCommand`, `parseReport` and
optionally `leakCommand` (contract documented at the top of that file). Discovery must use the framework's
own listing; if it cannot list case ids, return `tests: null` (file-level accounting). Never parse
human-readable output when a machine-readable reporter exists.

## 7. Cleanup after investigation

Delete probe scripts, temp logs and superseded run logs you created. Remove tools you tried and abandoned
(e.g. a `pytest-xdist` dependency or `-n` flags added only for the experiment). Leave the project as you found
it plus the intended change.
