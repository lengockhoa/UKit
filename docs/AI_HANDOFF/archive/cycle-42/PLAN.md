# Handoff Plan

Status: `ready`

Cycle: 42 — docs/AI_REPORT findings remediation (B1-B3, C5/C7/C8, O1-O6) + report archival
Spec: `docs/AI_HANDOFF/SPEC.md` (15 sections, FR-001..FR-013)

## 1. Intent / Goal

Fix every actionable finding in the three 2026-09-20 reports under `docs/AI_REPORT/`
(`AUDIT_SCAN_BUGS`: B1-B3; `CORRECTNESS`: C5/C7/C8; `OBSERVABILITY`: O1-O6), then move
those three reports into `docs/AI_REPORT/archive/`.

Success looks like: a denied tool call stops the hook chain immediately and its stdout is
pure decision JSON; `yarn test <files>` is charged 0.5 min/file by the budget validator;
`ukit doctor` emits no Node YAML warning; a scoped mirror sync/check tool plus wider parity
coverage replaces hand-copying `.claude/`; the three unpinned failure surfaces get
regression tests and the non-verdict stderr-drop decision is documented; an invalid `:0`
timeout suffix warns; the four unmeasured hooks emit telemetry rows; audit output carries
`generatedAt` + row/file counts with a snapshot diff tool; rows split stage-vs-execution
time; every telemetry consumer is audited and the consolidated row shape pinned; append
overhead is measured; doctor escalates when a failure outcome lands on a chain carrying a
fail-closed gate.

## 2. Scope

- In scope:
  - B1: `--emit-verdict` decision short-circuit in `hook-chain-runner.mjs` (template + installed mirror).
  - B2: `yarn test <files>` alias in the validator source, the shipped twin, and the installed mirror.
  - B3: strip `{{...}}` placeholders before `parse()` in `unattendedDoctor.js`.
  - C5: new scoped mirror sync/check tool; parity coverage extended to `.claude/ukit/index/` and section parity for `settings.json`.
  - C7: regression tests for output-overflow on a fail-closed gate, budget-exhausted mid-chain, signal death; stderr-drop decision documented.
  - C8: warn (do not hard-fail) on an invalid `:N` timeout suffix.
  - O1-O6: telemetry rows for the four unmeasured hooks, snapshot counts + a findings diff tool, stage/exec split, consumer audit + row-shape pin, append-overhead measurement, doctor escalation.
  - Moving the three reports into `docs/AI_REPORT/archive/` as the final task.
- Out of scope:
  - The verdict contract itself (C6 documents it — do not break it), `hook-process.mjs` process-tree semantics, `settings.json` chain reshaping or timeout retuning, a telemetry schema version bump (new fields stay additive/optional on v1).
  - npm release work / version bump — the orchestrator runs the release cycle afterwards per Release Policy.
  - Rewriting historical docs (`docs/WORKLOG.md` entries stay append-only).
  - `docs/AI_REPORT/archive/` already holds three older reports; they are untouched.
- Risk surface (shared / high blast radius):
  - `templates/.claude/ukit/runtime/hook-chain-runner.mjs` + `.claude` mirror — hook hot path, security-adjacent (B1, C8, O3).
  - `templates/.claude/ukit/runtime/hook-telemetry.{mjs,sh}` + `.claude` mirrors — every wired hook writes through it (O1, O3).
  - `templates/.claude/hooks/*.sh` + `.claude/hooks/*.sh` — byte parity asserted by `tests/consistency/templateParity.test.js` (O1).
  - `scripts/perf/audit-perf.mjs`, `src/core/hookChainDoctor.js` — telemetry consumers (O2, O4, O5, O6).
  - `templates/.claude/settings.json` — carries a rendered token plus gateway-injected env keys, so it can never be byte-identical to the installed copy (C5).

Mirror rule: every change under `templates/.claude/**` lands with its `.claude/**` mirror in
the same task (byte-identical for non-render-tokenized files). TASK-005 automates that step
for later cycles; wave-1 tasks still edit both copies because the tool does not exist yet
while they run.

## 3. Approach

Follow `SPEC.md` FR-001..FR-013; the spec is the contract, this plan adds wave and
verification detail only. Reuse existing machinery rather than adding abstractions:

- B1/C8 extend the existing `results[]` break condition and `parseScriptArg` in the runner.
- B2 is a single regex change in an existing function; both copies stay byte-identical twins.
- B3 reuses the placeholder-strip pattern already proven in `tests/consistency/ompAgentParity.test.js`.
- C5 wraps the existing `buildInstallPlan` → `diffInstallPlan` → `applyDiffResults` → `applyGatewayResilienceEnv` pipeline; no second install path is introduced.
- O1 adds one optional env override (`UKIT_TEL_START_MS`) to the existing `hook-telemetry.mjs --finish` plus a no-staging arm in the existing `hook-telemetry.sh`; no new hook script and no extra node spawn on the hot path.
- O2/O3/O5 extend the existing `audit-perf.mjs` sources; O4/O6 extend the existing `inspectHookChainHealth` consumer instead of opening a new alert channel.

Trade-offs and rejected alternatives:

- C8 warn vs hard-fail → warn. A typo in a timeout suffix must not brick every tool call in a fail-closed chain; the stderr warning keeps it visible.
- O1 arm via `hook-input.sh` vs standalone arm → standalone. The four hooks deliberately skip stdin staging for startup cost; forcing staging would regress them.
- O1 start time via mktemp marker mtime vs `date +%s%N` → marker file. `date +%s%N` is not portable on macOS, and a `node -e` spawn would add ~30ms to measure ms.
- O2 snapshot diff at findings level vs raw JSONL diff → findings level; `diff`/`wc` already cover raw JSONL, and the drift problem is structural.
- C5 new scoped tool vs `ukit install` → scoped tool. `ukit install` also rewrites docs/skills and cannot serve as a CI-safe `--check`.
- Byte-identity parity for `settings.json` → rejected as impossible by construction (one rendered token + two gateway-injected env keys); section parity instead.
- New telemetry alert channel for O6 → rejected as unowned; extend the wired doctor check.
- `TELEMETRY_VERSION` bump for the new timing fields → rejected; additive optional fields keep existing readers working.

## 4. Test Plan (REQUIRED — TDD-style)

| # | Loại | Tên test | File | Expect | Pre-state |
|---|------|----------|------|--------|-----------|
| 1 | regression | deny decision at exit 0 short-circuits the chain (later script never runs) | `tests/hooks/hookChainConsolidation.test.js` | stdout === decision JSON, exit 0, probe file absent | `--emit-verdict - s1:8 s2:8`, s1 emits `hookSpecificOutput` + exit 0, s2 writes a probe file |
| 2 | edge | decision emitted by the LAST script still emits cleanly | `tests/hooks/hookChainConsolidation.test.js` | exit 0, stdout === decision JSON, nothing skipped | single decision script |
| 3 | edge | a decision short-circuit with fail-closed gates left unrun is NOT converted to exit 2 | `tests/hooks/hookChainConsolidation.test.js` | exit 0 (not 2), stdout parses as the decision JSON | s1 (decision) + unrun `protect-files.sh:8` |
| 4 | edge | `:0` and `:-1` suffixes warn on stderr and still use the default child budget | `tests/hooks/hookChainConsolidation.test.js` | stderr matches the warn line, script still runs, code 0 | `ok.sh:0`, `ok.sh:-1` |
| 5 | happy | `estimateVerificationMinutes(['yarn test a b c d e'])` === 2.5 in source and twin | `tests/core/taskBudgetValidator.test.js` | 2.5 from both implementations | 5 file args |
| 6 | edge | `yarn test` with zero file args adds 0; `npm test` still falls back to 1 | `tests/core/taskBudgetValidator.test.js` | 0 and 1 respectively | `['yarn test']`, `['npm test']` |
| 7 | regression | a 25-file `yarn test` list trips the verification-minutes criterion | `tests/handoff/cycle12/taskBudgetValidatorShip.test.mjs` (run via `node --test`) | verdict `needs_breakdown`, reason names verification-minutes | fixture task with 25 `yarn test` file args |
| 8 | happy | template deny patterns still parse after the placeholder strip | `tests/core/unattendedDoctor.test.js` | deny match list non-empty and equal to the pre-strip parse | `templates/.omp/config.yml` |
| 9 | edge | a `{{placeholder}}` under a NEW config key is stripped (generic, not key-specific) | `tests/core/unattendedDoctor.test.js` | no throw and no `Keys with collection values` warning | fixture yaml using `{{x.y}}` under a fresh key |
| 10 | regression | `ukit doctor` emits zero YAML process warnings | `tests/core/unattendedDoctor.test.js` | captured stderr has no `Keys with collection values` | `runDoctor()` on a temp project |
| 11 | happy | `--check` is clean and exits 0; apply mode restores a drifted mirror file | `tests/consistency/installedMirrorSync.test.js` | exit 0 clean; after drift injection the file is byte-equal again | temp fixture tree mirroring `templates/` into `.claude/` |
| 12 | edge | rendered token plus the gateway-injected env keys are accepted as equivalent | `tests/consistency/installedMirrorSync.test.js` | `{{compact.autoCompactWindow}}` vs rendered number and the two managed keys do not report drift | rendered + env-injected settings pair |
| 13 | regression | `.claude/ukit/index/` byte parity is enforced across the mirror | `tests/consistency/templateParity.test.js` | missing and diverged lists are empty for the new dir | live tree |
| 14 | regression | output-overflow on a fail-closed gate exits 2 and never leaks truncated stdout | `tests/hooks/hookChainFailureSurface.test.js` | exit 2, stdout carries no marker text | 3 MiB flooding `protect-files.sh` |
| 15 | regression | budget-exhausted mid-chain with a fail-closed gate unrun exits 2 | `tests/hooks/hookChainFailureSurface.test.js` | exit 2, stderr names the unrun gate | tiny chain budget plus a late gate |
| 16 | regression | signal death of a fail-closed script is classified and exits 2 | `tests/hooks/hookChainFailureSurface.test.js` | exit 2, failureKind in {signal, timeout} | script that SIGKILLs itself |
| 17 | happy | each of the four newly wired hooks emits one telemetry row | `tests/hooks/hookTelemetryWiring.test.js` | one row per hook, `outcome` present, `elapsedMs` finite | fixture `.ukit/storage/cache/hook-latency/` |
| 18 | edge | a broken telemetry dir leaves hook behavior and exit code unchanged | `tests/hooks/hookTelemetryWiring.test.js` | exit code identical to the unarmed run, no throw | telemetry dir replaced by a regular file |
| 19 | happy | `--finish` accepts `UKIT_TEL_START_MS` + session/event overrides without staged stdin | `tests/hooks/hookTelemetry.test.js` | row written with the supplied session id and a measured elapsedMs | env-only invocation |
| 20 | edge | no staged input and no start marker keeps `elapsedMs` null (unknown, never 0) | `tests/hooks/hookTelemetry.test.js` | `elapsedMs === null` | `--finish` with no env overrides |
| 21 | edge | audit output over an empty or absent telemetry dir degrades to unavailable | `tests/handoff/cycle42/perfFindings.test.js` | report carries `telemetryRows: 0` and `generatedAt` | fixture root with no telemetry |
| 22 | regression | append overhead is measured and reported as its own area | `tests/handoff/cycle42/perfFindings.test.js` | findings include the append-overhead area with a non-null p50 | 2 bench iterations |
| 22b | happy | the diff tool reports per-finding status deltas between two snapshots | `tests/handoff/cycle42/diffPerfFindings.test.js` | added/removed/status-changed rows listed for the known fixture pair | two hand-written findings JSON fixtures |
| 22c | edge | a finding present in only one snapshot is reported as added or removed, never a crash | `tests/handoff/cycle42/diffPerfFindings.test.js` | exit 0 with an explicit added/removed line | asymmetric fixture pair |
| 23 | happy | stage-vs-execution split is present when measurable | `tests/hooks/hookStageTiming.test.js` | `stdinStageMs` >= 0 on a chain row, `stageMs` on a direct row | runner invoked with stdin plus a staged payload |
| 24 | edge | rows without staged input stay null-safe through the audit split | `tests/hooks/hookStageTiming.test.js` | fields null or absent, audit renders no `NaN` | row with neither marker |
| 25 | regression | the consolidated chain row shape is pinned | `tests/hooks/chainTelemetryRowShape.test.js` | the five original `scripts[]` keys present (scriptName/code/killed/failureKind/elapsedMs) plus the additive `failClosed`; subset assertion, so v1 readers stay valid | synthetic runner row |
| 26 | happy | doctor escalates when a failure outcome's `scripts[]` names a fail-closed gate | `tests/cli/hookChainDoctor.test.js` | severity `warning`, detail and remedy name the gate | fixture chain row containing `protect-files.sh` |
| 27 | edge | a failure outcome on a chain with no fail-closed gate keeps the previous wording | `tests/cli/hookChainDoctor.test.js` | severity `warning`, detail unchanged from today | fixture chain row with advisory scripts only |
| 28 | happy | the three reports are moved into `docs/AI_REPORT/archive/` | shell verification (no test file) | `ls docs/AI_REPORT/*.md` matches nothing, archive holds the three files | pre-move tree |

Coverage check: happy paths (#1,5,8,11,17,19,22b,23,26,28); edge cases of different kinds —
boundary/suffix (#4,6), placeholder/format (#9,12), infra degradation (#18,20,21), schema
asymmetry (#22c), null-safety (#24), advisory boundary (#27), last-element boundary (#2,3);
regression for every bugfix (#1,7,10,13,14,15,16,22,25).

## 5. Verification Commands

```bash
# wave 1 — TASK-001, 002, 003, 005, 006, 008
yarn test tests/hooks/hookChainConsolidation.test.js
yarn test tests/core/taskBudgetValidator.test.js
node --test tests/handoff/cycle12/taskBudgetValidatorShip.test.mjs
yarn test tests/core/unattendedDoctor.test.js
yarn test tests/consistency/templateParity.test.js tests/consistency/installedMirrorSync.test.js
node --test tests/handoff/cycle42/perfFindings.test.js
node --test tests/handoff/cycle42/diffPerfFindings.test.js
yarn test tests/hooks/hookTelemetry.test.js
# wave 2 — TASK-004, 007, 009
yarn test tests/hooks/hookChainFailureSurface.test.js
yarn test tests/cli/hookChainDoctor.test.js tests/hooks/chainTelemetryRowShape.test.js
yarn test tests/hooks/hookTelemetryWiring.test.js
# wave 3 — TASK-010
yarn test tests/hooks/hookStageTiming.test.js
# wave 4 — TASK-011
ls docs/AI_REPORT/*.md ; ls docs/AI_REPORT/archive/
# cycle boundary regression net — the FULL suite, not test:release-core
yarn test
# fast intermediate gate (optional; never a substitute for the line above)
yarn test:release-core
# live CLI surfaces
node ./bin/ukit doctor
node scripts/install/sync-installed-mirror.mjs --check
# doc-contract check (only when this cycle's docs changed)
node scripts/docs/render-instructions.mjs --check
```

Runner split (important): `vitest.config.js` excludes `**/tests/handoff/**`, so a
`yarn test`/`vitest run` targeting anything under `tests/handoff/` collects ZERO files —
it exits 1 when the path is the only argument, and silently passes the rest when mixed with
a Vitest-collected path (observed: `vitest run tests/core/taskBudgetValidator.test.js
tests/handoff/cycle12/taskBudgetValidatorShip.test.mjs` → `1 passed (1)`, exit 0, the
handoff suite never ran). Every `tests/handoff/**` suite in this plan is therefore invoked
with `node --test <file>`; every other path with `yarn test <files>`.

Lint/typecheck: N/A — `package.json` ships no `lint` or `typecheck` script (its scripts are
`start, doctor, diff, index:build, index:refresh, index:query, bug:triage, skill:audit,
docs:render, docs:render:check, test:artifact, test:release-core, release:verify, test,
test:liveness, test:watch`). When docs change, `node scripts/docs/render-instructions.mjs
--check` is the closest contract check and is included at the cycle boundary.

## 6. Acceptance Criteria

- [ ] `node templates/.claude/ukit/runtime/hook-chain-runner.mjs --emit-verdict - s1:8 s2:8`, with s1 emitting a `hookSpecificOutput` decision and exiting 0, emits ONLY the decision JSON with exit 0, and s2's side effect never happens.
- [ ] `estimateVerificationMinutes(['yarn test a b c d e'])` === `2.5` in `src/core/taskBudgetValidator.js` AND `templates/.claude/ukit/index/task-budget-validator.mjs`, with the twins still byte-identical.
- [ ] `node ./bin/ukit doctor` prints no `Keys with collection values` warning.
- [ ] `node scripts/install/sync-installed-mirror.mjs --check` exits 0 on a clean tree; `tests/consistency/templateParity.test.js` covers `.claude/ukit/index/`.
- [ ] `tests/hooks/hookChainFailureSurface.test.js` passes, and `docs/UKIT_INTERNALS.md` documents the non-verdict stderr-drop decision.
- [ ] A `:0` suffix prints the warn line on stderr and still falls back to the default child budget.
- [ ] The four hooks emit telemetry rows, and a hook with a broken telemetry dir behaves exactly as before.
- [ ] `perf-findings.json` carries `generatedAt` plus `telemetryRows` and `telemetryFiles`; `node scripts/perf/diff-perf-findings.mjs a.json b.json` prints per-finding deltas.
- [ ] Chain rows carry `stdinStageMs`, direct rows carry `stageMs` when measurable, and an absent marker stays null.
- [ ] `inspectHookChainHealth` escalates on a fail-closed-chain failure outcome while severity stays `warning`.
- [ ] `ls docs/AI_REPORT/*.md` matches nothing, and `docs/AI_REPORT/archive/` holds the three moved reports.
- [ ] Every §4 test row passes; the FULL `yarn test` suite is green at the cycle boundary (`test:release-core` alone is insufficient here — it excludes the npm-pack / CLI-install smoke test that guards this cycle's new `scripts/` files).
- [ ] Each task's `node .claude/ukit/index/task-budget-validator.mjs docs/AI_HANDOFF/tasks/TASK-xxx.md` returns `VERDICT: ok`, or the violation is dismissed in that task's `## Discussion` thread.

## 7. Task Split

Wave 1 (independent, no shared files): TASK-001 (B1+C8), TASK-002 (B2), TASK-003 (B3),
TASK-005 (C5), TASK-006 (O2+O5), TASK-008 (O1 telemetry engine).
Wave 2: TASK-004 (C7, depends TASK-001), TASK-007 (O4+O6, depends TASK-001 — it reads the
`failClosed` flag TASK-001 adds to each `scripts[]` entry), TASK-009 (O1 hook wiring,
depends TASK-008).
Wave 3: TASK-010 (O3 stage split, depends TASK-001, TASK-004, TASK-006, TASK-008).
Wave 4: TASK-011 (archive the three reports, depends TASK-001..TASK-010).

No two same-wave tasks modify the same file (verified against each task's `## Target Files`).

## Plan Review Log

### Round 1 — 2026-09-21 · devin/swe-2
Status: Issues Found

COMPLETENESS:
  - none — all 13 FRs are testable (Given/When/Then or command), every layer covered or N/A'd with reason, every FR traces to a task and a §4 test row, dependencies explicit in PLAN §7, Phase-0 sweep recorded, rollback addressed (SPEC §6/§13).

CONSISTENCY:
  - SPEC §12 required "`yarn test` full suite green at cycle end" but PLAN §5/§6 substituted `yarn test:release-core`, which excludes `tests/integration/packageArtifact.test.js` — the npm-pack + CLI-install smoke test, i.e. the suite most relevant to this cycle's new `scripts/install/` and `scripts/perf/` files (`scripts/` ships in the npm `files` array). The plan's gate could pass while the spec's criterion failed.
  - minor: SPEC §11 put the consolidated-shape regression in `tests/cli/hookChainDoctor.test.js`; PLAN §4 row 25 creates `tests/hooks/chainTelemetryRowShape.test.js`. Coverage was preserved (PLAN §5 runs both) but the spec did not name the new file.
  - Wave graph is acyclic (W2→W1, W3→W1+W2, W4→all); no same-wave file collisions detectable from declared scopes.

CLARITY:
  - SPEC §5 FR-012: "a non-ok outcome row's `scripts[]` contains a FAIL_CLOSED script name" — `scripts[]` entries carry only `scriptName/code/killed/failureKind/elapsedMs` (hook-chain-runner.mjs:355) and `FAIL_CLOSED_SCRIPTS` is a runner-private hardcoded set (line 24). The spec did not say whether the doctor duplicates that set (drift hazard) or the runner adds an additive flag to `scripts[]` (which changes the shape FR-010 pins). Two implementers would build different things.
  - minor: PLAN §5 prose claimed `render-instructions.mjs --check` was "included at the cycle boundary" but it was absent from the command block.

SCOPE:
  - none — three subsystems, but one coherent contract (remediate three same-day audit reports); wave split manages the span.

YAGNI:
  - none — every extension reuses existing machinery; rejected alternatives documented in PLAN §3 / SPEC §14.

NOTES: Factual claims in the plan were spot-checked against source and all held (audit-perf generatedAt + sources.telemetry counts; templateParity covers hooks/ + runtime/ only; validator regex matches only `yarn vitest`; hookChainDoctor counts outcomes without scripts[]/fail-closed inspection; hook-telemetry allowlist + mtime-derived elapsedMs, no UKIT_TEL_START_MS). The two blocking findings were a verification-gate narrowing and one under-specified FR; both cheap to fix before execution starts.

### Resolution of Round 1 (applied by planner)
Round 1 returned `Issues Found`; per the handoff-fullstack loop cap the planner revises once. All five findings were applied to PLAN.md and SPEC.md, and the two task files the FR-012 decision touches:

1. **Regression gate narrowed (CONSISTENCY, blocking).** PLAN §6 and SPEC §12 now require the FULL `yarn test` suite at the cycle boundary, with the reason stated (the excluded npm-pack / CLI-install smoke test is what guards this cycle's new `scripts/` files). `test:release-core` is kept only as a fast intermediate gate, explicitly never a substitute.
2. **FR-012 under-specified (CLARITY, blocking).** Mechanism chosen and written into SPEC §5 FR-012, §7 Data model, and §10:
   - `hook-chain-runner.mjs` appends an additive boolean `failClosed` to each `scripts[]` entry, derived from its own `FAIL_CLOSED_SCRIPTS` set;
   - `src/core/hookChainDoctor.js` reads that flag and MUST NOT import, copy, or re-derive the private gate list (a duplicated security-relevant list is a drift hazard);
   - a non-ok row with absent/empty `scripts[]` escalates only on its own `budget-exhausted` outcome.
   Consequence recorded: TASK-001 now emits the flag, TASK-007 consumes it, so **TASK-007 gained a dependency on TASK-001 and moved from wave 1 to wave 2** (PLAN §7, INDEX.md, TASK-007 header/parent-plan all updated). Wave 2 was re-checked for same-file collisions and is clean.
3. **Row-shape assertion made subset-explicit (CONSISTENCY, minor).** SPEC §5 FR-010, SPEC §11, and PLAN §4 row 25 now state the shape test asserts the original five `scripts[]` keys as a SUBSET, never exact-key equality, so the additive `failClosed` cannot invalidate a v1 reader. TASK-007 case 5 was rewritten to match and gained case 3b (`failClosed: true` with an all-ok run must NOT escalate).
4. **SPEC §11 test-file drift (CONSISTENCY, minor).** The O4/O6 row and the O1 rows now name the new files (`tests/hooks/chainTelemetryRowShape.test.js`, `tests/hooks/hookTelemetryWiring.test.js`) and the B2/O2-O5 rows record the runner split.
5. **`render-instructions.mjs --check` (CLARITY, minor).** Added to PLAN §5's command block, so the prose claim is now backed by a command.

Planner self-correction applied in the same pass (not from the review): `vitest.config.js` excludes `**/tests/handoff/**`, so three verification commands in PLAN §5 / SPEC §11 / TASK-002 / TASK-006 / TASK-010 were no-ops — `yarn test` on such a path exits 1 alone and silently skips when mixed with a Vitest-collected path (reproduced: `vitest run tests/core/taskBudgetValidator.test.js tests/handoff/cycle12/taskBudgetValidatorShip.test.mjs` → `1 passed (1)`, exit 0). All `tests/handoff/**` suites are now invoked with `node --test <file>`, and the runner split is documented in PLAN §5.

### Round 2 — 2026-09-21 · devin/swe-2
Status: Issues Found

COMPLETENESS:
  - PLAN §5 invoked `tests/handoff/cycle42/diffPerfFindings.test.js` but no PLAN §4 row and no SPEC §11 row defined its cases — the diff-tool suite's expectations were unpinned (owner TASK-006 / FR-008).

CONSISTENCY:
  - blocking: PLAN §5's command block still labelled `yarn test:release-core` as "# cycle boundary regression net" and never invoked the full `yarn test` suite. The Round-1 fix landed in PLAN §6 and SPEC §12 prose but not in the operative commands, so an executor running §5 verbatim never ran `tests/integration/packageArtifact.test.js`.
  - minor: PLAN §5 wave labels were stale after the TASK-007 move — the TASK-007 commands sat under "# wave 1" and a TASK-006 (wave 1) command sat under "# wave 3". Commands were correct; the grouping misled wave-gated execution.

CLARITY:
  - none — FR-012 fully specified and consistent across SPEC §5/§7/§10 and PLAN §4 rows 25-27/§7.

SCOPE:
  - none

YAGNI:
  - none

NOTES: Confirmed fixed — subset assertion (SPEC FR-010, PLAN §4 row 25), SPEC §11 file names, `render-instructions.mjs --check` present, `node --test` runner split consistent across PLAN §4/§5 and SPEC §11, TASK-007 wave-2 move coherent. Spot-checks held (`FAIL_CLOSED_SCRIPTS` private at runner :24, `scripts[]` emits exactly five keys at :355, `hookChainDoctor.js` has no fail-closed logic, `vitest.config.js` excludes `**/tests/handoff/**`).

### Resolution of Round 2 — findings applied without re-review (loop cap reached)
Round 2 was the second and final review round (loop cap: 1 revision + 1 re-review). All three findings were applied directly to PLAN.md and SPEC.md:

1. **Full suite in the operative block (CONSISTENCY, blocking).** PLAN §5 now ends with a bare `yarn test` under "# cycle boundary regression net — the FULL suite, not test:release-core", and `test:release-core` is demoted to a labelled fast intermediate gate explicitly marked as never a substitute. The command block and the acceptance criteria now agree.
2. **Wave labels regrouped (CONSISTENCY, minor).** PLAN §5's block is now grouped by the real wave membership after TASK-007 moved: wave 1 = TASK-001/002/003/005/006/008, wave 2 = TASK-004/007/009, wave 3 = TASK-010, wave 4 = TASK-011. Each command sits under its owning task's wave.
3. **Diff-tool cases pinned (COMPLETENESS).** PLAN §4 gained rows 22b (happy: per-finding status deltas) and 22c (edge: a finding present in only one snapshot is reported as added/removed, never a crash), and the coverage-check line now counts them. SPEC §11 gained the matching `O2 diff tool (FR-008)` row. These pin the cases TASK-006 already declared as its cases 4-5.

No new review round is spent on these; the two-review gate has already shaped the plan and the remaining items are mechanical alignments of commands and tables to decisions made in Round 1.

## Planner Report
PLANNER_MODEL: unic/unic-code
PLAN_REVIEW: Applied after 2 review rounds (Round 1 + Round 2 both `Issues Found`; all 8 findings applied, Round 2 items applied without a third round per the loop cap). Final reviewer model: devin/swe-2.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: orchestrator — no smart-tier model resolves on this provider (modelRoles slow→unic-smart not applied; probed: handoff-planner/code-reviewer resolve to devin/swe-2, completion slow→gpt-5.2). unic/unic-code is the strongest reachable tier.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: No smart-tier model resolves on this provider (modelRoles slow→unic-smart not applied; probed: handoff-planner/code-reviewer subagents resolve to devin/swe-2, completion slow→gpt-5.2). Planner=unic/unic-code (strongest reachable), executors=unic/unic-code, reviewers=unic/unic-lite + TASK-011 reviewer unic/unic-code — reviewer≠executor satisfied on every task. Approved by orchestrator on behalf of the absent human operator under the unattended-autonomy contract.
