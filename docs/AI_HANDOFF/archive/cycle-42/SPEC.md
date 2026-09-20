# SPEC — Cycle 42: docs/AI_REPORT findings remediation (B1-B3, C5/C7/C8, O1-O6) + report archival

## 1. Problem and context

Three audit reports dated 2026-09-20 (`docs/AI_REPORT/2026-09-20-AUDIT_SCAN_BUGS.md`,
`-CORRECTNESS.md`, `-OBSERVABILITY.md`) contain 12 actionable findings against the
hook-chain runtime, the task-budget validator, the doctor, telemetry, and the
template↔installed mirror. All findings are evidence-backed (live reproduction in the
reports). Cycle 42 fixes every actionable finding, then archives the three reports to
`docs/AI_REPORT/archive/` (the convention STATUS.md already documents for the
PERFORMANCE report).

Key current-state facts (verified 2026-09-21):

- `templates/.claude/ukit/runtime/hook-chain-runner.mjs` and `.claude/ukit/runtime/hook-chain-runner.mjs`
  are byte-identical. The runner's `--emit-verdict` loop (lines ~324-326) breaks only on
  `code === 2 || killed || (code !== 0 && FAIL_CLOSED)`. A script that prints a
  `hookSpecificOutput` permission decision and exits 0 does NOT stop the chain: later
  scripts still run (side effects leak — e.g. `pre-edit-backup.sh` backs up a file whose
  edit was denied) and their stdout is concatenated BEFORE the decision JSON
  (lines ~448-451), which breaks Claude Code's JSON validation. `skippedFailClosed`
  (lines ~334-336) has no exemption for an already-emitted decision.
- `src/core/taskBudgetValidator.js:54` regex `/^yarn\s+vitest(\s+run)?\b/` misses the
  `yarn test <files>` alias (package.json `"test": "vitest run"`), so the dominant
  verification-command form in this repo falls back to a flat 1 minute. The shipped twin
  `templates/.claude/ukit/index/task-budget-validator.mjs:40` has the same regex; the
  installed mirror `.claude/ukit/index/task-budget-validator.mjs` is currently identical.
- `src/core/unattendedDoctor.js:53-54` parses `templates/.omp/config.yml` raw; line 135
  contains `thresholdTokens: {{compact.autoCompactWindow}}`, which the `yaml` parser
  reads as a nested flow-mapping key → Node warning on every `ukit doctor`.
- `.claude/` mirror drift (C5): `templates/.claude/settings.json` carries one
  `{{compact.autoCompactWindow}}` token; installed `.claude/settings.json` has it rendered
  to `350000` plus two env keys injected by `applyGatewayResilienceEnv`
  (`CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK`, `CLAUDE_STREAM_IDLE_TIMEOUT_MS`).
  `tests/consistency/templateParity.test.js` byte-compares only `hooks/` and
  `ukit/runtime/`; `ukit/index/` and rendered files are uncovered. No scoped sync/check
  tool exists — `ukit install` is the only sync path and it rewrites everything.
- Telemetry gaps (O-group): `reinject-context.sh`, `auto-prune-bash.sh`,
  `reset-compact-pressure.sh`, `session-episode.sh` do not source `hook-input.sh` and emit
  no telemetry rows. `hook-telemetry.mjs --finish` derives `elapsedMs` from the staged
  payload file mtime (`UKIT_INPUT_FILE`) — hooks without staged input cannot use it.
  `hook-chain-runner` rows bypass `buildTimingRow` (raw `appendTelemetryRow`), so
  chain-only fields (`budgetMs`, `scripts[]`) already exist; `stdinStageMs` is absent.
  `scripts/perf/audit-perf.mjs` emits `generatedAt` but no row/file counts; no snapshot
  diff tool exists. `src/core/hookChainDoctor.js` counts failure outcomes but does not
  distinguish whether a fail-closed gate was in the chain.
- `:0` timeout suffix (C8): `parseScriptArg` (runner lines ~112-118) silently falls back
  to the default child budget on `:0`/negative — no warning.
- Failure-surface mapping (C7): tests cover killed fail-closed/advisory/exit-2 but do not
  pin `output-overflow` on a fail-closed gate, `budget-exhausted` mid-chain, or `signal`
  death; stderr of non-verdict scripts is dropped and undocumented.

## 2. Goals

- B1: a `hookSpecificOutput` decision emitted with exit 0 short-circuits the chain —
  no later script runs, stdout is exactly the decision JSON, `skippedFailClosed` does
  not convert it to exit 2.
- B2: `yarn test <files>` is estimated at 0.5 min/file in both validator copies.
- B3: `ukit doctor` emits zero Node YAML warnings.
- C5: a scoped sync/check tool exists for `.claude/` + `.omp/` runtime files, and parity
  coverage extends to `ukit/index/` + section-parity for `settings.json`.
- C7: the three unpinned failure surfaces have regression tests; the stderr-drop decision
  is documented.
- C8: `:0`/invalid suffix emits a bounded stderr warning (chosen default: warn, not
  hard-fail — see §14).
- O1: the 4 untelemetry hooks emit rows via the shared telemetry path.
- O2: audit outputs carry `generatedAt` + telemetry row/file counts; a snapshot diff tool exists.
- O3: rows carry a stage-vs-execution split (`stdinStageMs` chain-level; `stageMs` direct hooks).
- O4: all telemetry consumers audited; consolidated row shape pinned by a regression test.
- O5: telemetry append overhead measured inside `audit-perf.mjs`.
- O6: doctor escalates when a failure outcome lands on a chain containing a fail-closed gate.
- All three reports moved to `docs/AI_REPORT/archive/` as the final step.

## 3. Non-goals

- No changes to the verdict contract itself (C6 documents it — do not break it).
- No new hook scripts, no settings.json chain reshaping, no budget retuning.
- No telemetry schema version bump — new fields are additive/optional on v1 rows.
- No changes to `hook-process.mjs` process-tree semantics.
- No npm release work — release is orchestrator-run post-merge per Release Policy.
- `docs/AI_REPORT/archive/` already contains 3 older reports; they are not touched.
- The `docs/WORKLOG.md` stale reference to `docs/AI_REPORT/perf-findings.json` is a
  historical log line — left as-is (worklog entries are append-only history).

## 4. User journeys

- Maintainer runs `node ./bin/ukit doctor` → no Node warnings; hook-chain health check
  escalates only when failure outcomes hit fail-closed chains.
- Claude Code Edit|Write on a protected file → `protect-files.sh` denies → runner emits
  ONLY the deny JSON, exit 0; `pre-edit-backup.sh`/`skill-router.sh` never run.
- Planner runs `node .claude/ukit/index/task-budget-validator.mjs TASK-xxx.md` →
  `yarn test` commands cost 0.5 min/file, so oversized verification lists trip
  `needs_breakdown`.
- Maintainer edits `templates/.claude/**` → runs `node scripts/install/sync-installed-mirror.mjs`
  → installed mirror updated (render + env injection applied); `--check` in CI/tests
  fails on drift.
- Analyst runs `node scripts/perf/audit-perf.mjs` → output carries `generatedAt`,
  `telemetryRows`, `telemetryFiles`, stage/exec split, and append-overhead measurement;
  `node scripts/perf/diff-perf-findings.mjs a.json b.json` diffs two snapshots.

## 5. Functional requirements

- FR-001 (B1): decision short-circuit in `hook-chain-runner.mjs` (both copies).
  - Given: a chain where script N prints `{"hookSpecificOutput":{...}}` and exits 0
  - When: the runner executes the chain under `--emit-verdict`
  - Then: scripts after N never spawn; stdout is exactly script N's stdout (the decision
    JSON, nothing before/after); exit code 0; `skippedFailClosed` is false even when
    unrun scripts include fail-closed gates.
  - Error cases: decision emitted by the LAST script → same clean emit; decision script
    exits non-zero → existing code-2/fail-closed paths unchanged.
- FR-002 (B2): `estimateVerificationMinutes` treats `yarn test <files>` like
  `yarn vitest run <files>` (0.5 min per non-flag file arg) in
  `src/core/taskBudgetValidator.js` and `templates/.claude/ukit/index/task-budget-validator.mjs`
  (+ installed mirror).
  - Error cases: `yarn test` with no file args → 0 file args → 0 min for that command
    (not the 1-min fallback); `npm test`/`vitest` alone → unchanged fallback.
- FR-003 (B3): `readTemplateDenyMatches` strips `{{...}}` placeholders before `parse()`
  (same `replace(/\{\{[^}]+\}\}/g, '0')` pattern already used in
  `tests/consistency/ompAgentParity.test.js`).
  - Then: `node ./bin/ukit doctor` produces no `Keys with collection values` warning.
- FR-004 (C5): new `scripts/install/sync-installed-mirror.mjs` — scoped sync of
  `.claude/` + `.omp/` target paths using `buildInstallPlan` + `diffInstallPlan` +
  `applyDiffResults` + `applyGatewayResilienceEnv`; `--check` prints drifted paths and
  exits non-zero, default mode applies. Parity coverage: `templateParity.test.js` gains
  `.claude/ukit/index/` byte-parity; new `tests/consistency/installedMirrorSync.test.js`
  pins settings.json section-parity (rendered token + injected env keys).
- FR-005 (C7): new `tests/hooks/hookChainFailureSurface.test.js` pins:
  output-overflow on a fail-closed gate → exit 2; budget-exhausted mid-chain with a
  fail-closed gate unrun → exit 2; signal death of a fail-closed script → exit 2;
  non-verdict scripts' stderr is dropped under `--emit-verdict` → documented in
  `docs/UKIT_INTERNALS.md` as a deliberate decision (stderr is a diagnostic channel,
  not verdict payload; dropping it keeps stdout a clean JSON contract).
- FR-006 (C8): `parseScriptArg` warns on stderr (`[ukit] ignoring invalid timeout suffix
  "<arg>" — using default child budget`) when a `:N` suffix parses to ≤0 or non-finite;
  fallback behavior unchanged. Chosen default: warn, not hard-fail (§14).
- FR-007 (O1): `hook-telemetry.mjs --finish` accepts `UKIT_TEL_START_MS` (epoch ms) and
  `UKIT_TEL_SESSION_ID`/`UKIT_TEL_EVENT` env overrides so hooks without staged stdin can
  emit rows; `hook-telemetry.sh` gains a no-staging arm path (creates a start-marker
  temp file, exports `UKIT_TEL_START_MS` from its mtime — no extra node spawn on the
  hot path); the 4 hooks source it and trap `ukit_hook_telemetry_finish` on EXIT.
  - Error cases: missing runtime → sourcing fails silently (`|| true`), hook behavior
    unchanged; telemetry child wedged → existing 250ms watchdog SIGKILLs it.
- FR-008 (O2): `audit-perf.mjs` JSON + markdown outputs include `generatedAt` (already
  present), `telemetryRows`, `telemetryFiles`; new `scripts/perf/diff-perf-findings.mjs`
  prints per-finding status/severity deltas between two findings JSON files.
- FR-009 (O3): chain rows gain `stdinStageMs` (measured around `readStdinBounded`);
  direct-hook rows gain `stageMs` (staged-input mtime minus hook-start marker mtime,
  when both exist) via `buildTimingRow` allowlist extension; `audit-perf.mjs` reports
  exec-vs-stage split when `stageMs`/`stdinStageMs` present (null-safe otherwise).
- FR-010 (O4): audit of telemetry consumers — `src/core/hookChainDoctor.js`,
  `scripts/perf/audit-perf.mjs`, `tests/hooks/hookTelemetry.test.js`,
  `tests/liveness/laneBBounds.test.js` — confirmed compatible with consolidated
  `scripts[]` rows; a regression test pins the consolidated row shape. The shape test
  asserts the original five `scripts[]` keys as a SUBSET (never exact-key equality), so
  FR-012's additive `failClosed` boolean cannot break a v1 reader.
- FR-011 (O5): `audit-perf.mjs` micro-benchmarks `appendTelemetryRow` (in-proc append to
  a temp telemetry dir) and reports it as a measured area.
- FR-012 (O6): `inspectHookChainHealth` escalates detail/remedy when a non-ok outcome
  row's `scripts[]` contains a FAIL_CLOSED script name or `budgetExhausted` is true —
  severity stays `warning` (advisory posture unchanged).
  Mechanism (chosen, resolves the drift-vs-shape trade-off): the runner adds an additive
  boolean `failClosed` to each `scripts[]` entry at `hook-chain-runner.mjs:355` (derived
  from its own `FAIL_CLOSED_SCRIPTS` set at :24), and the doctor reads that flag. The
  doctor MUST NOT import or duplicate the runner's private set — a second copy of a
  security-relevant list is a drift hazard, and the runner is the only component that
  knows which paths it treated as gates. `failClosed` is additive and optional, so
  FR-010's pinned consolidated shape (`scriptName`/`code`/`killed`/`failureKind`/
  `elapsedMs`) stays a subset and v1 readers keep working; TASK-007's shape test asserts
  the old five keys are still present, not that the entry has exactly five keys.
  A non-ok row whose `scripts[]` is absent/empty (no per-script detail) escalates only
  when its own outcome is `budget-exhausted`; otherwise it keeps today's wording.
- FR-013: `git mv` (or `mv`) the three 2026-09-20 reports into `docs/AI_REPORT/archive/`.

## 6. Fullstack scope

### Backend
`src/core/taskBudgetValidator.js`, `src/core/unattendedDoctor.js`,
`src/core/hookChainDoctor.js`, `scripts/install/sync-installed-mirror.mjs` (new),
`scripts/perf/audit-perf.mjs`, `scripts/perf/diff-perf-findings.mjs` (new),
`templates/.claude/ukit/runtime/hook-chain-runner.mjs` + `.claude` mirror,
`templates/.claude/ukit/runtime/hook-telemetry.{mjs,sh}` + `.claude` mirrors,
`templates/.claude/ukit/index/task-budget-validator.mjs` + `.claude` mirror,
`templates/.claude/hooks/{reinject-context,auto-prune-bash,reset-compact-pressure,session-episode}.sh` + `.claude` mirrors.

### Database / schema / migrations
N/A — no database.

### API contract
N/A — internal CLIs and hook processes; contracts are stdout JSON / exit codes,
specified per-FR above.

### Frontend UI and state
N/A — no UI.

### Integration
Hook runner ↔ Claude Code `--emit-verdict` contract (stdout = verdict); telemetry
producers ↔ `hook-latency/*.jsonl` consumers (doctor, audit-perf).

### Security and permissions
B1 is a security-adjacent fix: denied tool calls must not run later chain scripts.
Telemetry rows stay metadata-only (allowlist). Sync tool writes only under `.claude/`
and `.omp/` target paths.

### Performance
Telemetry arming must not add a node spawn to the hook hot path (start-marker file
mtime, not `node -e`). Telemetry child keeps the existing ≤250ms bounded watchdog.

### Observability / logging
This cycle IS the observability work — see FR-007..FR-012.

### Deployment and rollback
Templates + installed mirror updated together (parity tests enforce). Rollback = git
revert; no user-facing migration.

## 7. Data model

Telemetry JSONL row (v1, additive): existing fields `v, ts, hookEvent, toolName,
toolUseId, hook, elapsedMs, outcome`; chain-runner rows add `budgetMs,
budgetExhausted, scripts[]` (existing, raw passthrough) and NEW `stdinStageMs`;
each `scripts[]` entry gains the NEW additive boolean `failClosed` (FR-012), so an
entry reads `{scriptName, code, killed, failureKind, elapsedMs, failClosed}`;
direct-hook rows add NEW optional `stageMs`. `audit-perf` findings JSON gains
`telemetryRows`, `telemetryFiles` at top level. Every addition is optional and
additive — `TELEMETRY_VERSION` stays 1, and a reader that ignores unknown keys keeps
working, which is why `src/core/hookChainDoctor.js`, `src/diagnostics/classifyHang.js`
and the liveness suites need no coordinated change.

## 8. API contract

N/A — see §6 API contract. CLI surfaces: `sync-installed-mirror.mjs [--check]`,
`diff-perf-findings.mjs <a.json> <b.json>`, `hook-telemetry.mjs --finish` (env-driven).

## 9. UI behavior

N/A — no UI.

## 10. Edge cases

- Decision emitted by last script in chain (no scripts skipped) — clean emit.
- Decision + later fail-closed gates unrun — exempt from skippedFailClosed, exit 0.
- `yarn test` with zero file args — 0 min contribution, not flat 1.
- `{{...}}` placeholder appearing in a NEW config key — strip is generic, not key-specific.
- `:0`, `:-1`, `:abc` suffixes — warn + fallback; `:0.5` remains valid.
- Hook without staged stdin AND without start marker — `elapsedMs` null (unknown, not 0).
- Telemetry dir absent — audit/doctor degrade to "unavailable", never crash.
- Findings diff where a finding id exists in only one snapshot — reported as added/removed.
- `output-overflow` on fail-closed gate — stdout truncated to '' (never leaks), exit 2.

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| B1 decision short-circuit | happy (deny short-circuits), edge (last-script decision), edge (skipped fail-closed exempt), regression (later script side-effect + stdout pollution) | tests/hooks/hookChainConsolidation.test.js |
| C8 suffix warn | happy (warn on :0), edge (:-1 / non-numeric) | tests/hooks/hookChainConsolidation.test.js |
| B2 estimator | happy (yarn test = 0.5/file), edge (yarn test no args), regression (25-file yarn test → needs_breakdown) | tests/core/taskBudgetValidator.test.js (vitest) + tests/handoff/cycle12/taskBudgetValidatorShip.test.mjs (`node --test`; `tests/handoff/**` is excluded from vitest) |
| B3 doctor | happy (deny matches parsed), edge (placeholder stripped), regression (zero warnings) | tests/core/unattendedDoctor.test.js |
| C5 sync tool | happy (check clean / apply fixes drift), edge (rendered token + injected env), regression (index/ parity) | tests/consistency/installedMirrorSync.test.js + templateParity.test.js |
| C7 failure surface | output-overflow fail-closed, budget-exhausted mid-chain, signal death | tests/hooks/hookChainFailureSurface.test.js (new) |
| O1 telemetry wiring (engine) | `--finish` with `UKIT_TEL_START_MS` writes a measured row; no marker keeps `elapsedMs` null (unknown, never 0) | tests/hooks/hookTelemetry.test.js |
| O1 telemetry wiring (hooks) | happy (each of the four hooks emits one row), edge (missing runtime → silent), edge (no stdin → arming skipped, no row) | tests/hooks/hookTelemetryWiring.test.js (new) |
| O2/O5 audit | happy (counts + generatedAt), edge (empty telemetry), regression (overhead measured) | tests/handoff/cycle42/perfFindings.test.js (new; `node --test`) |
| O2 diff tool (FR-008) | happy (per-finding status deltas), edge (finding in only one snapshot → added/removed, no crash) | tests/handoff/cycle42/diffPerfFindings.test.js (new; `node --test`) |
| O3 stage split | happy (stdinStageMs present), edge (stageMs null-safe) | tests/hooks/hookStageTiming.test.js (new) |
| O4/O6 doctor watch | happy (fail-closed escalation), edge (non-fail-closed stays info), regression (consolidated shape) | tests/cli/hookChainDoctor.test.js + tests/hooks/chainTelemetryRowShape.test.js (new) |
| Archive | reports moved, dir contents verified | shell verification (no test file) |

## 12. Acceptance criteria

- [ ] `node templates/.claude/ukit/runtime/hook-chain-runner.mjs --emit-verdict` on a
      deny-then-side-effect chain emits only the decision JSON, exit 0, no probe file.
- [ ] `estimateVerificationMinutes(['yarn test a b c d e'])` === 2.5 in both copies.
- [ ] `node ./bin/ukit doctor` stderr contains no `Keys with collection values` warning.
- [ ] `node scripts/install/sync-installed-mirror.mjs --check` exits 0 on a clean tree.
- [ ] New C7 test file passes; UKIT_INTERNALS.md documents the stderr-drop decision.
- [ ] `:0` suffix produces a stderr warning and still falls back to default budget.
- [ ] The 4 hooks produce telemetry rows (verified via fixture run in hookTelemetry tests).
- [ ] audit-perf output JSON has `telemetryRows`, `telemetryFiles`; diff tool runs.
- [ ] Chain rows carry `stdinStageMs`; direct rows carry `stageMs` when measurable.
- [ ] doctor escalates on fail-closed-chain failure outcomes (warning severity).
- [ ] `ls docs/AI_REPORT/*.md` → only archive/ remains; 3 files under archive/.
- [ ] `yarn test` full suite green at cycle end (wave-boundary regression net). This is
      the FULL suite, not `test:release-core`: `scripts/` ships in the npm `files` array, so
      the excluded `tests/integration/packageArtifact.test.js` (npm pack + CLI-install smoke)
      is exactly the test that guards this cycle's new `scripts/install/` and `scripts/perf/`
      entries. `test:release-core` is additionally run as a fast intermediate gate, never as
      a substitute.

## 13. Migration / upgrade steps

None for end users. For this repo: tasks touching `templates/.claude/**` must apply the
identical change to the `.claude/**` mirror (byte-identical for non-rendered files);
TASK-005's sync tool automates this going forward.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| C8: warn or hard-fail on `:0`? | Warn on stderr + fallback | Hard-fail on a config typo would block every tool call in a fail-closed chain — availability posture wins; the warning makes it visible. |
| O1: wire via hook-input.sh or standalone? | Standalone arm path in hook-telemetry.sh (start-marker file + env overrides) | The 4 hooks deliberately avoid stdin staging (gate-first fast paths); forcing hook-input.sh would regress their startup cost. |
| O1: how to get start ms without node spawn? | mktemp start-marker file, mtime = start | `date +%s%N` is not portable (macOS); a node spawn per hook would add ~30ms to measure ms — the marker file is free. |
| O2: diff tool scope? | Findings-JSON diff (per-finding status/severity), not raw JSONL diff | The drift problem is at the findings level; raw JSONL diff is `diff`/`wc` already. |
| O6: new alert channel or extend doctor? | Extend existing `inspectHookChainHealth` | A consumer already exists and is wired into `ukit doctor`; a new channel would be unowned. |
| B1: break on any `hookSpecificOutput` or only permissionDecision? | Any `"hookSpecificOutput"` substring (existing detection) | Matches the current decisionResult detector; all in-repo emitters are permission decisions; a future context-only emitter would need revisit — noted in Discussion. |
| C5: new tool vs `ukit install`? | New scoped tool wrapping the same plan/diff/apply pipeline | `ukit install` rewrites docs/skills too; drift checks need a scoped, CI-safe `--check`. |

## 15. Review checklist

- [x] Mọi FR testable (Given/When/Then hoặc command).
- [x] Mọi layer fullstack được cover hoặc ghi N/A có lý do.
- [x] Không còn instruction mơ hồ.
- [x] Dependencies giữa các phần đã ghi rõ (task-level, PLAN §7).
- [x] Legacy/unfinished work từ Phase 0 sweep đã được tính vào — INDEX empty,
      no stale tasks, no docs/TASKS.md, git status clean except RUN.md/PLAN/SPEC.
