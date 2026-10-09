# CI design: cross-platform test matrix

Status: workflow implemented in `.github/workflows/cross-platform-ci.yml` (helpers in `.github/ci/`), **not yet run**.
Triggers: push to `integration/c100-recovery` and manual dispatch only; no schedule, no PR trigger, no secrets,
`contents: read`. Windows and Linux are **not** native-verified until that workflow passes on those runners;
only macOS arm64 / Python 3.9 has run the tests below.

## Matrix
| runner | node | python |
|---|---|---|
| windows-latest | 22 | 3.12 |
| macos-latest | 22 | 3.12 |
| ubuntu-latest | 22 | 3.12 |

Local macOS dev uses Python 3.9; the lock must therefore stay valid for 3.9 and 3.12 (both have wheels for
every pin — verify per runner, see "Open verification").

## Steps (each job)
1. `actions/checkout`, `actions/setup-node` (22) with yarn cache, `actions/setup-python` (3.12).
2. `yarn install --frozen-lockfile`.
3. Restore **wheel cache** (pip cache dir), key = `${{ runner.os }}-${{ runner.arch }}-py${{ matrix.python }}-${{ hashFiles('tests/python/requirements-test.txt') }}`.
   Cache wheels only — never the venv itself (venvs are not relocatable across OS / Python / paths).
4. `yarn test:python:setup` — explicit provisioning: standard venv, `--only-binary=:all: --no-deps --require-hashes`, TLS untouched.
5. Targeted gates:
   - `yarn vitest run tests/consistency/testHomeIsolation.test.js tests/consistency/testHomeIsolationCrossPlatform.test.js`
   - `yarn vitest run tests/scripts/testPythonSite.test.js tests/scripts/c91ThumbnailArgs.test.js`
   - `yarn test:artifact` (npm pack contents, exclusion globs, path separators)
6. Before/after User Layer guard on the runner: hash `~/.ukit` and the Documents `UKit Support` dir; fail on any diff.
7. Full `yarn release:verify` stays a separate, manually approved job (not part of this matrix).

## Notes
- Hook tests execute `skill-router.sh` directly: on windows-latest they need Git Bash or an explicit, reasoned skip.
- Pillow/lxml native extensions come from PyPI wheels matching OS/CPU/ABI; there is no source-build fallback.
- Pin changes require regenerating `tests/python/requirements-test.txt` hashes from PyPI metadata and review.

## Open verification (needs a real run on each OS)
- `os.homedir()` follows USERPROFILE under the isolated env on Windows; 8.3 short temp paths vs `realpath`.
- Each pinned wheel exists for windows-latest (x64), ubuntu-latest (x64), macos-latest (arm64) on Python 3.12.
- venv layout `Scripts\python.exe` on Windows; `py -3` launcher discovery.
