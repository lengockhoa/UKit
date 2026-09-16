# TASK-011 — doctor --gateway: advisory profile resilience-key scan

- Status: `ready`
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
