# Test skill field trial (read-only dry run)

Date 2026-12-07. Tool: `template_project/.claude/ukit/index/test-speed-audit.mjs` (static scan only, no timing reports available, nothing was executed or written in the target projects). Only project names and aggregate counts are recorded; no file contents.

## Which owner projects have tests

| Project | Stack | Tests found |
|---|---|---|
| InspectPro SGH BE (python) | Flask-style app, requirements.txt | none |
| InspectPro KCC FE, EPortal FE, CMMS frontend, TicketSystem FE, DuraOne FE | Vue CLI / Nuxt | none (no test files, no test deps) |
| CMMS BE (BE_CMMS_FULL) | Python ASGI, pytest style | 1 file, 1 real test (second and third are commented out) |
| RPA_VKPC (BE_VKPC/things) | Python | 15 `test_*.py` files |
| DuraOne Browser | Python | 1 file |
| CKit | TypeScript, `node --test` | 168 files |
| CoreKit | JS (node:test) + Python | 4 JS + 6 py files |
| MCP | TS + Python | 2 files |

The six frontends/backends named in the brief have no tests: the trial for them is "no baseline to speed up" and the improvement workflow correctly stops at step 0 (add tests only via TDD on touched behaviour). Tests exist in sibling projects, which were scanned instead.

## Results

| Project | Summary |
|---|---|
| CKit | js 168 files, 1454 cases. sleep 48 files (all without fake timers), spawn 30, real-clock 21, env mutation 17 (11 without restore), oversized 7, unseeded random 6, polling 3, real-db 1. Top files: team-review-fixes, gui-multirun, gui-viewer, executor-stream (spawn + real sleep + env). Runner is `node:test` (detected as js-unknown). |
| RPA_VKPC | py 15 files, 0 collectable cases: every file is script-style (flag `no-cases`): runs `requests`/`subprocess` at import with real sleeps (9 files) and unmocked network (5). They are not tests; pytest/unittest would collect nothing. |
| CMMS BE | 1 file, 1 case, no flags (clean). |
| DuraOne Browser | 1 py file, script-style (`no-cases`), env mutation without restore. |
| CoreKit | js 4 + py 6, 88 cases; spawn 2 files, template-copy 1. Low risk. |
| MCP | 2 files, 10 cases; one script-style python file. |

## Findings about the tool

- The first run misreported script-style Python files as clean (0 cases, no flag); a `no-cases` flag was added because of this trial.
- `node:test` projects are detected only as `js-unknown`; static rules still apply, timing ingestion for them is not implemented (run per file with `time`).
- Static-only ranking uses a score; saveable seconds need `--timing` (vitest/jest json, pytest junit xml or `--durations` text). No project had a report and none was generated, because generating one means executing owner test suites.

## Limits
Heuristic regex scan (comment stripping is approximate; multi-line patterns can be missed or double-counted); no AST. Python parametrize expansion is not computed statically (`pytest --collect-only` is exact). Windows paths are normalised but not exercised on a Windows host.
