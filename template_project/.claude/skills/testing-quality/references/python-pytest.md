# Python test rules (pytest, unittest)

Plain-markdown reference for the `testing-quality` Hard Rules. Applies to Flask/FastAPI/Sanic/Django backends, scripts, services.

## Layout and what counts as a test
- Files `test_*.py` or `*_test.py` under `tests/`; functions `test_*`; fixtures in `conftest.py`. A file that runs requests/subprocess at import time (script style, no `def test_`) is NOT a test: it executes at collection and asserts nothing. Convert to functions with assertions, or move to `scripts/`.
- Pin `pytest`, `pytest-xdist` (optional), `pytest-timeout` in the test requirements, not in production requirements.

## Fixtures
- Scope by cost: `scope="session"`/`"module"` for read-only expensive things (app, engine, schema, template dir); function scope only for mutable state. Every app/client/DB fixture uses `yield` + teardown (`try/finally`).
- Build data with factories (plain functions/dataclasses, `factory_boy`, `polyfactory`) taking overrides; NEVER copy-paste 30-line dict literals; NEVER share a mutated object between tests.
- Files/paths: `tmp_path` / `tmp_path_factory` (session shared, read-only). Env/attrs/cwd: `monkeypatch.setenv/setattr/chdir` (auto-restored). NEVER `os.environ[...] =`, `os.chdir`, `sys.path.insert` bare.

## Database
- Real engine (Postgres/MySQL) only in integration tests, once per session; each test runs inside a transaction that is rolled back (`connection.begin()` + `Session(bind=connection, join_transaction_mode="create_savepoint")`, Django `pytest.mark.django_db` / `TestCase`, `transaction=False`). Unit tests use `sqlite://:memory:` or a fake repository.
- NEVER `create_all/drop_all` per test; NEVER point tests at a developer/staging/production database; refuse to run when the URL is not a test DB (assert in conftest).

## Time, network, processes
- No `time.sleep`/`asyncio.sleep(n)` for synchronization: `freezegun`/`time-machine`, `monkeypatch.setattr(time, "sleep", ...)`, or poll a predicate with a deadline.
- Network: `responses` / `requests_mock` (requests), `respx` (httpx), `aioresponses` (aiohttp), `pytest-httpserver` for a real local server; block everything else with `pytest-socket` (`--disable-socket --allow-unix-socket`).
- Subprocess: call the `main(argv)` / Click `CliRunner` / FastAPI `TestClient` / Flask `test_client()` / Sanic `app.asgi_client` in-process; keep <=2 real-process boundary tests.
- Randomness: `random.seed`, `Faker.seed(0)`, inject `uuid4`; assert on sorted output.

## Parametrize and markers
- `@pytest.mark.parametrize` counts per expanded case against the file budget ("Sizes and budgets" table in `SKILL.md`). Give `ids=`. Do not parametrize over a spawned process.
- Markers `unit`, `integration`, `slow`, `e2e` registered in `pytest.ini` (`--strict-markers`). Quarantine: `@pytest.mark.quarantine(owner="x", until="2026-02-01", reason="...")` plus a conftest hook that fails after `until`; NEVER `--reruns`, `flaky`, or silent `xfail(strict=False)`.

## pytest-xdist readiness
`pytest -n auto` is safe only when: no shared files/ports (use `tmp_path`, port 0), DB per worker (`worker_id` fixture → schema/db name suffix), no order dependence (`-p no:randomly` must not be needed; try `pytest-randomly`), session fixtures idempotent per worker, no module-level global mutation. Prove with `pytest -n 2` and `-p randomly` passing before enabling. Parallelism never replaces fixing slow tests.

## Measure
`pytest --durations=0 --durations-min=0.05 -q --junitxml=junit.xml` → feed `junit.xml` (or the saved `--durations` text) to `test-speed-audit.mjs --timing`. `--setup-show` reveals fixtures rebuilt per test; `-p no:cacheprovider` for read-only checkouts; `--collect-only -q` counts cases incl. parametrize.

## unittest
`setUpClass`/`tearDownClass` (once) over `setUp` (every test) for expensive state; `addCleanup` over `tearDown` for undo; `subTest` is one case for budgets but still reports separately. `unittest.mock.patch` as decorator/context manager only.
