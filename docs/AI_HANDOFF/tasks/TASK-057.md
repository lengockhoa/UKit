# TASK-057 — Lane-D fixes: wiring, manifest, handoff-state machinery

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004/FR-007/FR-008, §6 lane D, §8 contract, §13 migration
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix every `BUG-C21-*` row assigned `Lane: D` in `docs/AI_HANDOFF/BUGS-2.6.2.md` — settings/manifest wiring defects, template↔installed drift that silences hooks, and handoff-state machinery that can block forever (prime suspect: stale `RUN.md` live cursor making the Stop gate reject every stop in later sessions).

## Target Files

- `.claude/settings.json`, `.claude/settings.local.json`, `templates/.claude/settings*.json`, `templates/.omp/config.yml`, `.omp/config.yml`, `manifests/**` — per register `Surface:` rows only. `templates/.omp/config.yml` is exclusively lane D's (carved out of lane B's `templates/.omp/**`).
- `docs/AI_HANDOFF/RUN.md` semantics (staleness/expiry contract text if the fix is docs-side; code-side fixes still land in the owning lane's files — coordinate via Discussion).
- `tests/manifest/**`, `tests/consistency/**`, `tests/handoff/**` — this lane owns these trees in wave 3.
- Foreign-set files ONLY when a lane-D row's `Cross-lane files:` field grants them (SPEC §6 lane-assignment rules) — majority-ownership rule.
- `docs/AI_HANDOFF/BUGS-2.6.2.md` — status/commit fields of own rows only.

## Progress

Lane-D fixes implemented + verified; see Executor Report below.

## Test Cases (REQUIRED — TDD per bug)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | per assigned bug: repro RED → fix → GREEN | mechanism reproduced with fixture settings/manifest/state files | register row evidence |
| 2 | edge (terminal state) | stale live cursor cannot block forever | seeded stale RUN.md yields loud recovery or bounded block-with-instructions (SPEC FR-004) | synthetic stale cursor fixture |
| 3 | edge (drift) | wiring fixes cover both template and installed sides | parity/coverage suites assert template ≡ installed after fix | drift fixture |
| 4 | edge (reinstall) | fixes survive `ukit install` | managed-file overwrite reapplies wiring correctly on reinstall (SPEC §13) | install-pipeline fixture |
| 5 | regression | lane suite slice green | `yarn test tests/manifest tests/consistency tests/handoff` pass | full lane slice |

## Test Files

- `tests/manifest/settingsHookCoverage.test.js` (extend if wiring fix confirmed), `tests/consistency/*.test.js`, `tests/handoff/*.test.js` per bug.

## Verification Commands

```bash
yarn test tests/manifest tests/consistency tests/handoff
diff -rq templates/.claude/settings.json .claude/settings.json   # drift closed or explained
```

## Acceptance Criteria

- [ ] Every Lane-D register row at `fixed` with test name + commit recorded.
- [ ] Stale-cursor mechanism resolved: either proven-safe verdict stands, or fix gives it a loud terminal state.
- [ ] Wiring changes carried by manifest/install path — no manual user step (SPEC §13).
- [ ] No diff outside register-listed files.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-053

## Interfaces

- Consumes: `BUGS-2.6.2.md` rows `Lane: D`; lane-A register notes for assertions needing `tests/handoff/**`.
- Produces: `fixed` register rows; corrected wiring/state machinery; consumed by TASK-058 gate.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: claude-code (agent harness)
- EXECUTOR_MODEL: claude-opus-4-8 (main session model; exact API id unavailable to executor)
- EXECUTOR_SUBAGENT: none — all work executed inline in this session
- Status: `done`
- Commit: see `milestone: lane-d fixes` on branch `handoff/task-057`

### Per-bug status

| Bug | Status | Fix | Regression test |
|---|---|---|---|
| BUG-C21-05 | fixed | `templates/.claude/settings.json` — timeouts raised so host timeout ≥ stage(2000ms)+deadline+1000ms margin: completion-gate 4→8, task-watchdog 4→8, record-execution 4→8 (3 sites), compress-output 8→12 (its deadline is 8000ms). JSON has no comment syntax; derivation is asserted by the test. | `tests/manifest/settingsHookCoverage.test.js` — per-hook timeout vs declared `UKIT_HOOK_STAGE_MS`/`UKIT_HOOK_DEADLINE_MS` |
| BUG-C21-14 | fixed | `manifests/platform.full.yaml` — added item `ukit-index-task-budget-validator-script`. Chose the precise file item over a directory item: the existing per-file items carry `requires` edges other items depend on, so swapping to a dir item would break the dependency graph. The new coverage test immunizes the next added index module instead. | same file — walks `templates/.claude/ukit/index/`, asserts every file is covered by a non-link manifest item |
| BUG-C21-15 | fixed | all three consumers now treat `Phase: blocked` as terminal, matching `stop-coordinator.mjs`: `handoff-resume.sh`, `context-window-guard.sh`, `context-hardcap-gate.sh` (`/^(done\|blocked)\b/i`). | `tests/handoff/cycle21/runCursorTerminalPhase.test.mjs` — blocked fixture: no resume injection, no grace window, no mid-flight nag; live-phase controls still pass |
| BUG-C21-04 (granted files only) | fixed | converted every synchronous fs call inside the deadline-guarded node blocks of `context-window-guard.sh` and `context-hardcap-gate.sh` to async (`fs.promises`); the `'wx'` grace-slot claim preserved via `fsp.open(path,'wx')`. Other C21-04 files are lane A's. | same file — static check: zero `fs.*Sync(` inside each node block |
| BUG-C21-16 | fixed | decision: REGISTER (it is an advisory exit-0 gate). Added to `templates/.claude/settings.json` PreToolUse Bash chain (after context-hardcap-gate), to `HOOK_EVENT_MAP.tool_call.Bash` and `ADVISORY_SCRIPTS` in `templates/.omp/hooks/pre/ukit-bridge.js`. Updated the mandated `installPipeline.test.js` assertion + `ompHookBridge.test.js` classification table (both recorded in the register row). | `settingsHookCoverage.test.js` wiring tests + updated `installPipeline.test.js` Bash-chain assertion |
| BUG-C21-17 | fixed | added `codex-context-budget` to `templates/ukit/storage/config.json` `subagents.decisionPolicy.decisions`. | `tests/consistency/runtimeConfigParity.test.js` — shipped decisions array must equal `buildDefaultRuntimeConfig()` |

### RED_OUTPUT (before fixes)

```
FAIL handoff-resume: Phase: blocked emits no resume injection: unexpected resume injection: UKIT HANDOFF RESUME — an unfinished handoff-fullstack run was found on disk. Phase: blocked — waiting on maintainer decision
FAIL context-hardcap-gate: Phase: blocked gets no grace window (hard block): expected hard block exit 2, got 0; stderr: CONTEXT OVER CAP — grace 1/10 (~5000 tokens >= 1000). An unfinished handoff run is in flight (Phase: blocked ...)
FAIL context-window-guard: Phase: blocked emits no mid-flight directive: stale-run nag leaked: UKIT CONTEXT ALERT ... A handoff run is mid-flight (RUN.md — Phase: blocked ...). DO NOT stop ...
FAIL context-window-guard.sh: node block uses no synchronous fs calls (C21-04): + [ 'mkdirSync', 'readFileSync', 'writeFileSync' ] - []
FAIL context-hardcap-gate.sh: node block uses no synchronous fs calls (C21-04): + [ 'closeSync','existsSync','mkdirSync','openSync','readFileSync','readdirSync','rmSync','writeFileSync','writeSync' ] - []
FAIL all RUN.md consumers treat done|blocked as terminal
FAIL settingsHookCoverage > registered timeout for {completion-gate,task-watchdog,record-execution,compress-output}.sh covers stage + deadline + margin
FAIL settingsHookCoverage > every template file under .claude/ukit/index/ is covered by a manifest item → [templates/.claude/ukit/index/task-budget-validator.mjs]
FAIL settingsHookCoverage > registers verification-guard.sh on PreToolUse Bash → expected false to be true
FAIL settingsHookCoverage > omp bridge maps tool_call.Bash to verification-guard.sh → not contained
FAIL runtimeConfigParity > shipped decisions matches code default → missing 'codex-context-budget'
```

### Verification Output

- `yarn test tests/manifest tests/consistency tests/handoff` → **406 tests passed**, 1 failed suite: `configDocsSync > root CLAUDE.md/AGENTS.md keep the Release Policy mirror` — `Error: No test found in suite`. PRE-EXISTING/environmental: root `CLAUDE.md`/`AGENTS.md` are gitignored dev mirrors absent in a fresh worktree; the describe collects zero `it`s and vitest flags the empty suite. Not touched by this task; identical on a clean clone.
- `diff -rq templates/.claude/settings.json .claude/settings.json` → differs ONLY on the `{{compact.autoCompactWindow}}` render placeholder (`150000` installed vs placeholder template) — drift explained, intentional.
- `yarn test tests/hooks` (full suite) → 642 passed, incl. contextWindowGuard/contextHardcapGate/handoffResumeHook/ompHookBridge/autoPermissionHooks.
- `yarn test tests/integration/installPipeline.test.js` → 138 passed (install pipeline ships `task-budget-validator.mjs` + wires verification-guard).
- `yarn test tests/render tests/stack` → 40 passed.
- `node tests/handoff/cycle21/runCursorTerminalPhase.test.mjs` → 10/10 checks passed.

### Note

- The worktree lacked the gitignored installed mirror (`.claude/hooks`, `.claude/ukit`, `.claude/skills`, `.claude/settings.json`, `.ukit/storage/config.json`, `.omp/`); materialized byte-identical copies from `templates/` (with render placeholders filled) so the parity suites exercise the real dev-mirror contract — mirrors are gitignored, no diff pollution.
- FR-004 stale-cursor mechanism: `Phase: blocked`/abandoned cursors can no longer block/nag forever — all four RUN.md consumers share the `done|blocked` terminal predicate.
- SPEC §13: all wiring changes are carried by `templates/` + `manifests/` — `ukit install` reapplies them; no manual step.
- `tests/handoff/**` excluded from vitest by config — the cycle21 suite is a plain `node` script per the established pattern; run it directly.
