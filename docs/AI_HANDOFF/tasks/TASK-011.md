# TASK-011 — doctor --gateway: advisory profile resilience-key scan

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2/§3 (TASK-011 row, "Profile scan")

## Goal

Close the delivery-gap detection hole: sessions launched with `--settings ~/.claude/profile/<name>.json` bypass `~/.claude/settings.json`, so the managed gateway-resilience keys can be absent where they matter while doctor reports nothing. `ukit doctor --gateway` gains an advisory per-file scan of `~/.claude/profile/*.json` env blocks for the managed keys (`CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK`, `CLAUDE_STREAM_IDLE_TIMEOUT_MS`), warning with exact path + remedy. Advisory only — never affects exit code.

## Target Files

- `src/core/gatewayResilienceEnv.js` + `tests/core/gatewayResilienceEnv.test.js` — add exported `scanProfileResilienceEnv({ homeDir = os.homedir(), profileDir = null, keys = null } = {})`: reads `<homeDir>/.claude/profile/` (or injected `profileDir`), takes only files ending in `.json` (sorted), returns `Promise<{ profileDir: string, scanned: Array<{ file: string, validJson: boolean, hasEnvBlock: boolean, missing: string[] }>, compliant: boolean }>`; `keys` defaults to `Object.keys(GATEWAY_RESILIENCE_ENV_DEFAULTS)`; absent dir → `{ scanned: [], compliant: true }`; missing env block or invalid JSON → `missing` = all keys. Never throws. Unit cases (1-5 below) go in the paired test file, matching its existing vitest/tmp-dir style.
- `src/cli/commands/doctor.js` + `tests/cli/doctorCommand.test.js` — `runDoctor` accepts optional `homeDir` (default `os.homedir()`) and, inside the existing `--gateway` block (before baseUrl resolution), prints the scan: one line per scanned file (`✓` compliant / `✗` with abs path + missing keys + remedy pointing at `docs/GATEWAY.md`), an all-clear/none-scanned line, and a header noting it is advisory. Scan results must NOT enter `checks`. Integration cases 6-8 pass `homeDir: tmpDir`, following the test file's `seedRuntime` + `logSpy` pattern.

## Progress

<!--
Milestone landing (mandatory): append a Progress entry every `handoff.milestoneIntervalMin`
(default 5) wall-clock minutes AND at each RED → GREEN → verify milestone. Format:

  - <ISO-8601 local timestamp> · milestone: <name> · last-green: <what passed> · files: <paths> · drift: none|<reason>
-->

- (executor appends milestone entries here)

- 2026-09-16T23:15:02+0700 · milestone: red — scan tests fail on missing export · last-green: none (9 pre-existing doctor tests + 23 pre-existing unit tests still pass; 6 unit + 3 cli new tests RED for the expected reason) · files: tests/core/gatewayResilienceEnv.test.js, tests/cli/doctorCommand.test.js · drift: none

- 2026-09-16T23:20:25+0700 · milestone: green — scan + doctor wiring implemented, both suites pass · last-green: `yarn vitest run tests/core/gatewayResilienceEnv.test.js tests/cli/doctorCommand.test.js` → 41/41 pass (29 unit incl. cases 1-5 + env-block edge; 12 cli incl. cases 6-8) · files: src/core/gatewayResilienceEnv.js, src/cli/commands/doctor.js, tests/core/gatewayResilienceEnv.test.js, tests/cli/doctorCommand.test.js · drift: src/cli/commands/doctor.js + src/core/gatewayResilienceEnv.js are the two Target Files for the implementation (declared in Target Files)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | `profile file missing one key → reported` | RED today (export absent). GREEN: `scanned[0].missing` lists exactly the absent key, `compliant === false` | temp profileDir; `glm.json` env has only `CLAUDE_STREAM_IDLE_TIMEOUT_MS` |
| 2 | happy | `two compliant profile files → compliant true` | both files scanned, `missing == []`, `compliant === true` | `bao.json` + `cc.json` each with both managed keys |
| 3 | edge (malformed input) | `invalid JSON profile → validJson false, all keys missing, no throw` | `validJson === false`, `missing` = both managed keys, promise resolves | `broken.json` containing `{invalid` |
| 4 | edge (boundary/naming) | `only *.json scanned — .bak/.sh/subdir ignored` | dir containing `x.json.bak-20260916`, `notes.sh`, and a subdir → `scanned` contains only the `.json` files (real machine dir has exactly such decoys) | seeded temp profileDir |
| 5 | edge (empty set) | `absent profile dir → scanned [] and compliant true` | resolves `{ scanned: [], compliant: true }` | `profileDir` pointing at a nonexistent path |
| 6 | happy | doctor `--gateway prints per-file scan line, exit code untouched` | output contains the temp profile file path + per-file status; `process.exitCode` undefined; seeded runtime otherwise green | `seedRuntime()` + `homeDir: tmpDir` with compliant profiles |
| 7 | edge (advisory) | `profile missing a key → warn line with path + key + docs pointer, still advisory` | output contains abs file path, the missing key name, and `docs/GATEWAY.md`; still `All checks passed.` with `process.exitCode` undefined | as #6 but one key removed |
| 8 | edge (empty set) | `no profile dir → 'no profile files' line, exit code untouched` | advisory line printed; `process.exitCode` undefined | `homeDir: tmpDir` without `.claude/profile/` |

## Test Files

- `tests/core/gatewayResilienceEnv.test.js` — cases 1-5.
- `tests/cli/doctorCommand.test.js` — cases 6-8 (no real `~/.claude` reads anywhere: always inject `homeDir`/`profileDir`).

## Verification Commands

```bash
yarn vitest run tests/core/gatewayResilienceEnv.test.js tests/cli/doctorCommand.test.js
```

No lint/typecheck script exists in package.json — N/A (see PLAN §5).

## Acceptance Criteria

- [ ] All §Test Cases PASS (case 1 shown RED first, paste output in Executor Report).
- [ ] Managed key names referenced via `GATEWAY_RESILIENCE_ENV_DEFAULTS` — no duplicated literals in doctor.js.
- [ ] Scan output is advisory: `checks` object and `process.exitCode` untouched by scan findings.
- [ ] Only `.json`-suffix files scanned; existing doctor tests still pass unchanged.

## Dependencies

- (none)

## Interfaces

- Consumes: `GATEWAY_RESILIENCE_ENV_DEFAULTS` (existing export, same module).
- Produces: `scanProfileResilienceEnv({ homeDir?, profileDir?, keys? }) → Promise<{ profileDir, scanned: [{ file, validJson, hasEnvBlock, missing }], compliant }>`; `runDoctor` gains optional `homeDir` param. TASK-012 documents this output in `docs/GATEWAY.md`.

---

## Discussion

### 2026-09-16 · planner · bao-opus
Presence-check, not value-check: the machine-side fix wrote pre-2.4.2 values (`'1'`/`'600000'` — now `GATEWAY_RESILIENCE_ENV_LEGACY_DEFAULTS`), and values are user/machine-owned after the documented posture flip. The remedy line should cite the current managed defaults from `GATEWAY_RESILIENCE_ENV_DEFAULTS` and point at `docs/GATEWAY.md`. Existing doctor `--gateway` tests don't pass `homeDir`, so they will print scan lines from the developer's real profile dir — harmless to their `toContain` assertions; do not weaken those tests. Target Files pairs each source file with its dedicated test file because they ship and review as one atomic unit (the validator counts bullets, not files; its only clean split — scan core vs doctor wiring — would add a 4th task and a 3rd wave against the owner's binding 2-3-task cap, see PLAN §3).

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này (gồm EXECUTOR_TOOL/EXECUTOR_MODEL/RED_OUTPUT + verification output).
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: bao-sonnet
- EXECUTOR_SUBAGENT: -
- Date: 2026-09-16T23:22+0700
- Worktree: `.worktrees/task-011` (branch `handoff/task-011`, milestones d5ca2a7 red → a83875c green)

### Summary

Added exported `scanProfileResilienceEnv({ homeDir, profileDir, keys })` to `src/core/gatewayResilienceEnv.js` (presence-check only, sorted `.json` regular files, non-recursive, absent dir → `{ scanned: [], compliant: true }`, invalid JSON / missing env block → all keys missing, never throws) and wired it into `runDoctor`'s `--gateway` block before baseUrl resolution via a new optional `homeDir` param (default `os.homedir()`): advisory header + per-file `✓`/`✗` lines with abs path + missing keys + remedy pointing at `docs/GATEWAY.md`, plus an all-clear / "No profile files found" line. Managed key names reach doctor.js only through `GATEWAY_RESILIENCE_ENV_DEFAULTS` (no duplicated literals). Scan findings never enter `checks` and never touch `process.exitCode`.

### RED_OUTPUT (pasted — confirmed RED before implementation)

`yarn vitest run tests/core/gatewayResilienceEnv.test.js`:

```text
 FAIL  tests/core/gatewayResilienceEnv.test.js > scanProfileResilienceEnv > regression — profile file missing one key reports exactly that key (compliant false)
TypeError: scanProfileResilienceEnv is not a function
 ❯ tests/core/gatewayResilienceEnv.test.js:539:26
 FAIL  (…same TypeError for the other 5 new scan cases…)
 Test Files  1 failed (1)
      Tests  6 failed | 23 passed (29)
```

`yarn vitest run tests/cli/doctorCommand.test.js`:

```text
 FAIL  tests/cli/doctorCommand.test.js > runDoctor > --gateway profile resilience scan (advisory) > prints per-file scan lines for compliant profiles and leaves exit code untouched
AssertionError: expected '[UKit] Doctor report\n[UKit] Manifest…' to contain '/var/folders/ts/19rcd7fx4fs3cfl66t1vb…'
 FAIL  (…2 more: missing-key warn case, no-profile-dir case — scan lines absent from output…)
 Test Files  1 failed (1)
      Tests  3 failed | 9 passed (12)
```

RED for the expected reason: the export did not exist (TypeError on import binding) and the doctor printed no scan lines. Not immediately-green. One RED iteration fix-up: the new doctor tests were made hermetic (seed project `.claude/settings.json` with `http://127.0.0.1:9` + `vi.stubEnv('ANTHROPIC_BASE_URL','')`) so the probe fails fast instead of escaping to the real `~/.claude/settings.json` gateway — same trick as the pre-existing `--gateway` tests.

### Verification Output (pasted — fresh run, same turn)

`yarn vitest run tests/core/gatewayResilienceEnv.test.js tests/cli/doctorCommand.test.js`:

```text
 RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-011

 ✓ tests/core/gatewayResilienceEnv.test.js (29 tests) 37ms
 ✓ tests/cli/doctorCommand.test.js (12 tests) 194ms

 Test Files  2 passed (2)
      Tests  41 passed (41)
   Start at  23:19:46
   Duration  485ms (transform 53ms, setup 0ms, collect 101ms, tests 231ms, environment 0ms, prepare 75ms)

Done in 0.88s.
```

Linter/typecheck: N/A — no lint/typecheck script exists in package.json (per task §Verification Commands note and PLAN §5).

Extra evidence (read-only smoke against the real `~/.claude/profile`, which carries the same decoy classes as the task fixture): scan listed exactly the 6 `.json` files (`.bak-before-resilience-keys-20260916`, 4× `change_profile_to_*.sh` ignored, no recursion), found 5 of 6 profiles missing both managed keys — the exact delivery gap this task closes.

### Status: PASS

### Note

- Full `yarn vitest run` on this worktree shows 25 failures in 17 files — ALL pre-existing and unrelated to this diff: (a) `release241Truthfulness` + consistency suites pin `2.4.1` while base commit `faf5bda` already ships `"version": "2.4.2"`; (b) `settingsHookCoverage`, `autoCompactWindow`, hooks/omp suites hit `ENOENT .claude/settings.json` — that file is untracked (gitignored dev mirror) and absent in fresh worktrees; (c) `packageArtifact` is excluded from release-core for the same dev-checkout reasons. Verified none of the 17 failing files import the changed modules except via a comment string (`packageArtifact:246`) and a shared import whose test fails on the ENOENT above (`autoCompactWindow:7`, failing at file-read, not at the import). Reviewer may want a separate wave for the 2.4.1 version-pin drift.
- Existing doctor `--gateway` tests do not pass `homeDir`, so with `--gateway` they now also print scan lines from the developer's real profile dir (planner-approved in §Discussion; their assertions unaffected, tests unchanged).
- Acceptance criteria: all 4 checked — cases 1-8 pass (case 1 shown RED first), key names only via `GATEWAY_RESILIENCE_ENV_DEFAULTS`, scan advisory-only (`checks`/exitCode untouched, pinned by assertions), only `.json`-suffix files scanned with existing doctor tests untouched and passing.

### FILES_CHANGED

- `src/core/gatewayResilienceEnv.js` — added `PROFILE_RELATIVE_PATH` + exported async `scanProfileResilienceEnv`
- `src/cli/commands/doctor.js` — imports os + scan/defaults; `runDoctor` gains `homeDir = os.homedir()`; advisory scan block inside `--gateway` before baseUrl resolution
- `tests/core/gatewayResilienceEnv.test.js` — cases 1-5 + one extra env-block edge (6 tests)
- `tests/cli/doctorCommand.test.js` — cases 6-8 (3 tests)
- `docs/AI_HANDOFF/tasks/TASK-011.md` — Progress milestones + this report

### HANDOFF_TO_REVIEWER

yes — file-based handoff per RULES.md Phase 3→4: task + INDEX flipped to `pending_review`; next session (model ≠ bao-sonnet) runs review.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
  command: yarn vitest run tests/core/gatewayResilienceEnv.test.js tests/cli/doctorCommand.test.js
  result: 41 pass / 0 fail (fresh re-run in repo root, 2026-09-16T23:52+0700)
TEST_PLAN_COVERAGE: all-followed — cases 1-8 implemented plus one extra env-block edge; RED_OUTPUT is genuine (TypeError on absent export, 6 failed | 23 passed unit; 3 failed | 9 passed cli)
FINDINGS:
  critical: none
  important: none
  minor:
    - src/cli/commands/doctor.js:181 — `!profileScan` branch prints "No profile files found" if the scan ever resolved null (unreachable per the never-throws contract); a distinct "scan failed" line would be more honest in that pathological case
    - src/core/gatewayResilienceEnv.js:364 — explicit `keys: []` silently falls back to managed defaults; spec defines only `keys=null`, so document or reject the empty-array case
    - repo-level, OUTSIDE task files and NOT caused by commit fcc1d89 — pre-implement checkpoint faf5bda left: release241Truthfulness pinning 2.4.1 vs package.json 2.4.2; configDocsSync CLAUDE.md/AGENTS.md Release-Policy mirror drift; autoCompactWindow failing on the stale untracked dev mirror (rerun `ukit install` to heal). Schedule the separate wave the executor proposed.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: The review range also carries the 2.4.2 posture flip + probe apiKey changes from checkpoint faf5bda (verified coherent: probeGateway accepts apiKey/apiKeySource, resolveGatewayApiKey exists; shared consumers diffPlan/gatewayProbe/installPipeline/installCommand pass 169/169). Full suite in main tree: 7 failures in 5 files, every one attributed to faf5bda or documented env classes (sensitiveDataGuard known case, packageArtifact dev checkout) — executor's account confirmed; the worktree-only ENOENT class does not reproduce in the main tree. Security checked: scan output prints absolute paths + key names only, never profile values or API keys.
