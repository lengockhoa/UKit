# Improve an existing project's test suite

Procedure for any stack. Never delete a test, weaken an assertion, skip or exclude a file to get speed. Stack detail: `js-vue.md`, `python-pytest.md`; conversion patterns and proof: `fast-tests.md`. The machine may be loaded: run single files, never several suites in parallel; record load in the report.

## 0. Detect
`node .claude/ukit/index/test-speed-audit.mjs --root <project> --summary` prints frameworks (vitest/jest/mocha/@vue/test-utils/pytest/unittest/xdist), file and case counts. Projects with zero tests: stop; use the TDD cycle for the behaviour you touch (no bulk generated tests). Script-style `test_*.py` files (flag `no-cases`) are not tests.

## 1. Measure (baseline)
| Framework | Command | Feed to audit |
|---|---|---|
| vitest | `npx vitest run --reporter=json --outputFile=.perf/vitest.json` | `--timing .perf/vitest.json` |
| jest | `npx jest --json --outputFile=.perf/jest.json` | `--timing .perf/jest.json` |
| pytest | `pytest --durations=0 -q --junitxml=.perf/junit.xml` | `--timing .perf/junit.xml` (or the saved durations text) |
| unittest | `python -m pytest` if installable, else time per module | — |
| node:test | `node --test --test-reporter=spec` per file with `time` | static only |
Keep `.perf/` out of git. Baseline = median of 3 runs per target file (single-file commands, same machine state). Note total wall, file count, case count.

## 2. Inventory
`node .claude/ukit/index/test-speed-audit.mjs --root <project> --timing .perf/<report> --md .perf/plan.md --json .perf/plan.json`. It lists anti-pattern flags (spawn, sleep, polling, install, git-init, template-copy, network(-unmocked), real-db/db-no-rollback, env-no-restore, nondeterministic, real-clock-unfrozen, per-test-setup, spawn-loop, vue-full-mount, oversized, no-cases). Static only (no timing) → ranked by a static score; with timing → by estimated saveable seconds. It is read-only and a heuristic: confirm each finding by reading the file.

## 3. Rank
Take top files by saveable seconds; typically 20 files ≈ half the time. Prefer conversions that remove whole classes (one shared fixture used by 30 files) over one-off edits. Record the plan (file, flag, planned conversion, expected seconds).

## 4. Convert in waves (3-5 files)
For each file: write the equivalence record first.
- Case count after >= before (parametrize expanded: `pytest --collect-only -q`, vitest json `assertionResults` length).
- Old assertion → new assertion map (same matcher, same expected value).
- Mutation check: flip the production condition the test guards; the converted test must fail.
- Before/after wall: median of 3 single-file runs, same machine state; report both.
- Keep <=2 real-boundary tests (process/network-shaped) per command.
Commit one wave per commit with the numbers in the message. A wave that makes anything slower or flaky is reverted.

## 5. Lock
- Case and time budgets ("Sizes and budgets" table in `SKILL.md`) enforced on new/changed files (UKit projects: `test-batches.mjs audit`; elsewhere: CI step reading the JSON report, failing when a file exceeds its recorded budget or regresses >1.5x + 500 ms vs its history median).
- Baseline file `test-budgets.json` (`{ "tests/path/to/file.test.js": 1500 }`) committed; changes may only lower values unless the commit message records why.
- Flaky list with owner + expiry; CI fails on expired entries.
- Re-run the audit after each wave and at the end; report totals before/after and what was NOT converted and why.

## Report contract
Frameworks, baseline totals, waves done (files, seconds before/after medians), flags remaining, budgets locked, quarantined tests (owner/expiry), limits (loaded machine, heuristics, unmeasured files).
