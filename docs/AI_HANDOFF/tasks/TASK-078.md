# TASK-078 — Lane-B fixes: runtime/index/omp/storage bugs + async-boundary fixes

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004/FR-005/FR-006/FR-007/FR-008, §6 lane B, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix every `BUG-C23-*` row assigned `Lane: B` in `docs/AI_HANDOFF/BUGS-2.6.5.md` — runtime-module hangs, unbounded/non-converging storage growth, lock/spawn gaps, async-export boundary fixes inside `.mjs`/omp surfaces, the `buildCompactThresholds` double-read if confirmed, sweep-swallow and crash-streak file issues if confirmed. Async/sync boundary fixes REQUIRE the caller census attached to the row BEFORE editing (FR-007). One bug ↔ one RED regression test ↔ one fix ↔ one commit slice. If the gate assigned this lane zero rows → `cancelled_superseded` per SPEC §14.

## Target Files

- `.claude/ukit/runtime/*.mjs` (except `hook-input.*` — lane A), `templates/.claude/ukit/runtime/**` (except `hook-input.*`) — per register `Surface:` rows.
- `.claude/ukit/index/*.mjs`, `templates/.claude/ukit/index/**` — per register rows.
- `templates/.omp/**` EXCEPT `config.yml` (lane D owns), `.omp/**` EXCEPT `config.yml` — per register rows.
- `.ukit/storage/**` EXCEPT `config.json` (lane D owns) — per register rows (bounds/sweeps/state writers).
- `.claude/ukit/*.json` top-level state files (incl. `*.lock`) — per register rows.
- `tests/liveness/**` except `classifyHang.test.js` (lane C owns) — new/extended regression tests.
- Foreign-set files ONLY when a lane-B row's `Cross-lane files:` field grants them (SPEC §6) — async-caller fixes may need `.sh` call sites; the row's `Cross-lane files:` grant MUST name them explicitly before edit.
- `docs/AI_HANDOFF/BUGS-2.6.5.md` — status/commit fields of own rows only (edit protocol from TASK-076).

## Progress

## Test Cases (REQUIRED — TDD per bug)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | per assigned bug: repro test RED before fix, GREEN after | mechanism from the register row reproduced in a temp-dir/stubbed fixture | register row evidence |
| 2 | edge (convergence) | growth bound actually reached | for each fixed bound: deterministic trigger (not only probabilistic), bound holds when writes stop; expected drain stated in code comment | synthetic N-file backlog fixture |
| 3 | edge (async-caller) | signature/caller fixes complete | caller census attached to row; every shipped call site `await`s (or safe-typed fallback wired); zero stale sync callers; `node --check` clean on every touched module | census list |
| 4 | edge (isolation) | diff touches only register-listed files | `git diff --name-only` subset of Target Files + register Surface paths incl. granted `Cross-lane files:` | post-fix diff |
| 5 | regression | lane suite slice green | `yarn test tests/liveness` + `yarn test tests/index` pass; C22 bound suites unaffected | full lane slice |

## Test Files

- `tests/liveness/c23LaneBFixes.test.js` (or per-bug `tests/liveness/<name>.test.js` / `tests/index/<name>.test.js` created by executor) — per SPEC §11.

## Verification Commands

```bash
yarn test tests/liveness
yarn test tests/index
node --check .claude/ukit/runtime/*.mjs .claude/ukit/index/*.mjs
git diff --name-only        # isolation check vs register rows
```

## Acceptance Criteria

- [ ] Every Lane-B register row at `fixed` with test name + commit recorded.
- [ ] Async-boundary fixes: caller census attached; zero stale sync callers; wrong-branch undefined/NaN paths closed.
- [ ] Growth fixes: deterministic bound trigger + documented convergence; no O(n) hot-path scan beyond cap.
- [ ] Template + installed mirror edited together; parity suites green.
- [ ] No diff outside register-listed + granted files.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-076

## Interfaces

- Consumes: `BUGS-2.6.5.md` rows `Lane: B` (+ `Cross-lane files:` grants); `audit/lane-b-runtime.md` + `audit/lane-e-residual.md` evidence + caller census.
- Produces: `fixed` register rows; consumed by TASK-081 gate.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: swe-2-medium
- EXECUTOR_SUBAGENT: feature-implementer
- Status: PASS

### RED_OUTPUT (per row, vitest before fix — commit 6434a5d)

- BUG-C23-01 ×3: `AssertionError: expected false to be true` — spawned module crashed RC=1, stderr carried the error, stdout had ZERO `systemMessage` JSON (e.g. `post-edit ERROR: Path escapes project root` stderr-only).
- BUG-C23-02: hung-stdin spawn exited 0 inside the deadline but stdout carried only the bare `[ukit-skill-router] …` text — `expected false to be true` on systemMessage JSON. (Note: on this platform a small same-tick `stdout.write` IS delivered before `exit(0)`; the missing §8 JSON shape is the RED mechanism; delivery hardened via `fsSync.writeSync(1)` per spec regardless.)
- BUG-C23-03 ×2: `expected false to be true` — both gates exited 2 with the reason on stderr only; stdout had no §8 JSON.
- BUG-C23-04 ×5: `expected false to be true` — all four .mjs exited 0 on deadline with empty stdout; handoff-resume.sh emitted nothing before reap.
- BUG-C23-08: `AssertionError: expected 1 to be greater than or equal to 2` — state.json `handoff.count` pinned at 1 every invocation (dedupe write clobbered the slot); release-at-cap unreachable.
- BUG-C23-09: `Error: buildCompactThresholds blocked on a second capacity read` (4s race) — one-shot FIFO record hung on the second `readFile`.
- BUG-C23-10 ×3: `expected 3 to be +0` — no `noteSweepFailure` export; sweeps failed silently.
- BUG-C23-13 ×2: `expected null to be +0` — `import()` ran main(), child killed at 5s timeout while parked on stdin/fs.

Suite pre-fix: **18 failed / 1 passed**. Post-fix: **19 passed (19)**.

### Verification Output

- `vitest run tests/liveness/c23LaneBFixes.test.js` → 19/19 PASS (worktree root).
- `vitest run tests/liveness tests/index` → **23 files / 374 tests, all PASS**.
- Adjacent hook suites (stopCoordinator, outputCompression, reinjectContext, safePatchProtocol, handoffResume, compactThreshold, hookTelemetry, executionLedger{,Cli}) → 196/197 PASS; sole failure = `handoffResumeHook` template↔installed parity comparing MAIN-repo template (pre-merge HEAD) to installed twin carrying this fix — expected mid-handoff artifact, files byte-identical within this lane's scope.
- `node --check` clean on all touched `.mjs`.
- Installed twins synced byte-identical (`cmp` verified ×7 files).
- `git diff --name-only` scoped to register rows + granted `handoff-resume.sh` + `tests/liveness/`.

### Fix summary (per row)

- C23-01: `emitSystemMessage` (writeSync §8 JSON) added in `main().catch` of output-compression, reinject-context, post-edit-verify (+ stale-spec-check same class).
- C23-02: deadline emission rewritten as `fsSync.writeSync(1, JSON.stringify({systemMessage}))`.
- C23-03: `emitSystemMessage` paired on both exit-2 block paths; stderr reason kept.
- C23-04: bounded §8 degrade + writeSync on deadline expiry in all 4 .mjs + handoff-resume.sh.
- C23-08: dedupe write spreads `{...current, lastStop}` — handoff streak survives; breaker fires at cap.
- C23-09: `resolveCompactCapacity(config, {record})` accepts the already-read record; single read per `buildCompactThresholds`.
- C23-10: exported `noteSweepFailure` (1st + every 25th, writeSync §8) wired into all three sweep catches; convergence comment corrected to write-dependent drain.
- C23-13: `invokedPath`/`import.meta.url` direct-run guard on both modules' bottom `main()`.

---

## Reviewer Report

- REVIEWER_TOOL: claude-code
- REVIEWER_MODEL: swe-2-medium
- REVIEW_TARGET_TYPE: diff (`143681e..380f691` + fallout `efca101`)
- VERDICT: **APPROVED-WITH-MINOR**

### Findings

1. `templates/.claude/ukit/index/stale-spec-check.mjs:223` — **minor**: `emitSystemMessage` on the exit-2 path is unconditional; under `--json` stdout then carries verdict JSON + systemMessage = two lines, the exact corruption `efca101` repaired in post-edit-verify (`if (!json)` guard) but never mirrored here. Latent — no shipped caller passes `--json` (grep-verified); sibling parity argues for the same guard.
2. `output-compression.mjs` / `execution-ledger.mjs` / `hook-telemetry.mjs` `noteSweepFailure` — **informational**: `sweepFailureCount` is per-process; every failing hook spawn announces once (the 25-failure rate-limit only binds inside long-lived importers). Louder than "one per N" across invocations but bounded (1 line/spawn) and consistent with §8 posture — acceptable.
3. C23-08 verified: `alreadyCoordinatedThisStop` (stop-coordinator.mjs:600) precedes `evaluateHandoffCursor`→`bumpHandoffStallCount` (:625→512), so `{...current, lastStop}` preserves the streak; regression test drives 6 distinct-session invocations past the dedupe window and asserts monotonic `handoff.count` + advisory release at cap — proves the row.
4. §8 contract holds: all new emissions are `fsSync.writeSync(1, JSON.stringify({systemMessage}))`, single-line, deadline/crash/block paths only; `efca101` correctly keeps `--json` verdict stdout single-line (installed twin carries the guard at :248).
5. C23-09: `resolveCompactCapacity(config,{record})` optional param is backward compatible; sole caller is `buildCompactThresholds` (`isHardCapExceeded` routes through it); src mirror already single-read. FIFO one-shot test proves single read.
6. Dual-twin: all 9 touched files byte-identical `templates/`↔`.claude/` (cmp-verified); diff scope clean (register rows + granted `handoff-resume.sh` + tests + own register/task rows). Suite: 19/19 green this run.
