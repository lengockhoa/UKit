# Handoff Plan

Status: `planned` — Cycle C40

## 1. Intent / Goal

Fix all remaining items in `docs/AI_REPORT/archive/2026-09-20-PERFORMANCE.md` (P3 record-execution
cost, P4 heaviest-hook spawn cost, P5 hook-proliferation budget, P6 outer-timeout
invariant), with full test + review, then archive the report into `archive/cycle-40/`.
Core mechanism: `.mjs` in-proc module steps in `hook-chain-runner.mjs` (SPEC §FR-001).

## 2. Scope

- In scope: `hook-chain-runner.mjs` module steps; 3 new hook modules
  (`record-execution.mjs`, `sensitive-data-guard.mjs`, `block-dangerous.mjs`);
  `hook-field-salvage.mjs` helper; `execution-ledger.mjs` emitter; settings.json +
  omp bridge wiring; budget/margin guard test; docs/CHANGELOG/version bump + archive.
- Out of scope: merging matcher groups, other .sh ports, SessionEnd chain, telemetry-sink merge.
- Risk surface: `settings.json` (template + installed) and `ukit-bridge.js` (template + .omp)
  are contested across tasks → all wiring consolidated in TASK-005 (single owner).
  Declared contested-file ownership (single writer each):
  - `hook-chain-runner.mjs` → TASK-001 sole writer, including `FAIL_CLOSED_SCRIPTS`
    `.mjs` additions (land in W1 so fail-closed-skip test is passable; TASK-005 verifies
    only — never edits the runner).
  - `tests/hooks/chainTimeoutSuffixes.test.js` (`SCRIPT_ARG_RE` `.mjs` extension) →
    TASK-005 sole writer, same wave as the arg swap — no wave boundary goes red.
  - `tests/hooks/hookChainBudget.test.js` → TASK-006 sole writer; T005 wiring parity
    lives in `chainWiringModuleSteps.test.js` instead.
  Fail-closed verdict bytes must not drift (byte-parity tests).

## 3. Approach

Waves (maxParallelAgents=2, no same-wave file sharing):

- W1: TASK-001 (runner `.mjs` step support + tests) ‖ TASK-002 (salvage helper +
  `sensitive-data-guard.mjs` port + thin .sh wrapper) — contract pinned in SPEC §8.
- W2: TASK-003 (`block-dangerous.mjs` port) ‖ TASK-004 (`record-execution.mjs` +
  ledger emitter).
- W3: TASK-005 (wire all 3 module steps into settings.json ×2 + ukit-bridge.js ×2 +
  FAIL_CLOSED/ADVISORY sets + parity tests + `chainTimeoutSuffixes.test.js` regex
  update — same commit, keeps W3 boundary green).
- W4: TASK-006 (P5/P6 guard: `hookChainBudget.test.js` + UKIT_INTERNALS note;
  consumes T005's regex read-only).
- W5: TASK-007 (docs sync, version bump 2.7.4→2.7.5, CHANGELOG, WORKLOG, archive note).

## 4. Test Plan (REQUIRED — TDD-style)

| # | Loại | Tên test | File | Expect | Pre-state |
|---|------|----------|------|--------|-----------|
| 1 | unit | `.mjs` step runs in-proc, stdout replayed in order | tests/hooks/hookChainModuleSteps.test.js | results entry + replayed stdout | fixture .mjs step |
| 2 | edge | step throw → 'error'; deadline → 'timeout'/killed | same | taxonomy values correct | throwing/sleeping .mjs |
| 3 | regression | fail-closed .mjs skipped after mid-chain break → deny | same | skippedFailClosed fires | chain with trailing fail-closed .mjs |
| 4 | unit | sensitive-data-guard.mjs blocks on sk-... payload, byte-parity vs .sh | tests/hooks/sensitiveDataGuardModule.test.js | identical stderr+systemMessage | corpus fixtures |
| 5 | edge | salvage complete vs incomplete field | same + hookFieldSalvage tests | complete→scan, incomplete→refuse | truncated JSON text |
| 6 | regression | node-crash equivalent → fail-closed refusal (BUG-C21-03 parity) | sensitiveDataGuardModule.test.js | code 2 + refusal message | module throw fixture |
| 7 | unit | block-dangerous.mjs blocks each DANGEROUS pattern; scrubbed safe-text passes | tests/hooks/blockDangerousModule.test.js | code 2 / code 0 parity vs .sh | command corpus |
| 8 | regression | record-execution.mjs writes identical ledger receipt; malformed payload silent pass | tests/hooks/recordExecutionModule.test.js | receipt row equality; code 0 | payload fixtures |
| 9 | unit | wiring: all groups use .mjs args, :N preserved, bridge mirror 1:1 | tests/hooks/chainWiringModuleSteps.test.js | assertion pass | final settings+bridge |
| 10 | regression | guard rejects: dropped suffix, shrunk outer margin, 9th step | tests/hooks/hookChainBudget.test.js | collectMismatches non-empty | mutated fixtures |
| 11 | unit | per-step telemetry row per `.mjs` step (`hook` = basename `.mjs`, same buildTimingRow schema) | tests/hooks/hookChainModuleSteps.test.js | row appended per module step | tmp telemetry dir |
| 12 | unit | sensitive-data-guard direct CLI mode via thin .sh wrapper; existing suite green | tests/hooks/sensitiveDataGuard.test.js + sensitiveDataGuardModule.test.js | unchanged green | spawn `.sh` wrapper |
| 13 | edge | block-dangerous empty/missing command → pass; pipe-to-shell → block | tests/hooks/blockDangerousModule.test.js | code 0 / code 2 parity | `{}` + piped fixtures |

Note: §4 is a summary — each TASK-* inherits the authoritative matrix in SPEC §11 verbatim.

## 5. Verification Commands

```bash
yarn test tests/hooks/hookChainModuleSteps.test.js tests/hooks/sensitiveDataGuardModule.test.js \
  tests/hooks/blockDangerousModule.test.js tests/hooks/recordExecutionModule.test.js \
  tests/hooks/chainWiringModuleSteps.test.js tests/hooks/hookChainBudget.test.js \
  tests/hooks/chainTimeoutSuffixes.test.js \
  tests/hooks/hookChainConsolidation.test.js tests/hooks/blockDangerous.test.js \
  tests/hooks/sensitiveDataGuard.test.js tests/hooks/ompHookBridge.test.js
yarn test   # full suite at every wave boundary
```

## 6. Acceptance Criteria

- [ ] SPEC §12 checklist satisfied (verdict byte-parity, telemetry rows, constraints kept).
- [ ] All task tests PASS; full `yarn test` green at each wave boundary.
- [ ] Reviewer verdict APPROVED / APPROVED-WITH-MINOR per task.
- [ ] Version bumped, CHANGELOG + WORKLOG + docs updated, report archived to cycle-40.

## 7. Task Split

| Task | Title | Wave | Depends |
|------|-------|------|---------|
| TASK-001 | Runner `.mjs` module-step support | W1 | — |
| TASK-002 | sensitive-data-guard.mjs port + salvage helper | W1 | — |
| TASK-003 | block-dangerous.mjs port | W2 | T001 (contract), T002 (salvage) |
| TASK-004 | record-execution.mjs + ledger emitter | W2 | T001 (contract) |
| TASK-005 | Wire module steps + bridge + parity tests + SCRIPT_ARG_RE update | W3 | T001–T004 |
| TASK-006 | Hook budget/margin guard + docs note | W4 | T005 |
| TASK-007 | Finalize: docs, version bump, archive | W5 | T006 |

## Planner Report
PLANNER_MODEL: claude-opus-4-6 (unic-smart) — handoff-planner subagent
PLAN_REVIEW: Issues Found ×2 rounds; all findings applied (Round 3 log) — proceeding per loop cap

## Plan Review Log

### Round 1
**Issues Found**

1. **BLOCKING — W3 wave boundary goes red:** `chainTimeoutSuffixes.test.js` regex update is scheduled in TASK-006 (W4), but the settings/bridge `.sh`→`.mjs` arg swap lands in TASK-005 (W3). The existing `SCRIPT_ARG_RE` will reject or miss `.mjs:N` args, failing the mandatory "full `yarn test` green at every wave boundary" at the W3→W4 gate. Move the regex update into TASK-005 (or TASK-001).
2. **FAIL_CLOSED registry ownership gap:** plan test #3 (fail-closed `.mjs` skipped mid-chain → deny) belongs to TASK-001 (W1), but `FAIL_CLOSED_SCRIPTS` additions are assigned to TASK-005 (W3). TASK-001 cannot pass test #3 unless it adds at least a fixture entry to the runner's static set — which also makes `hook-chain-runner.mjs` contested between T001 (W1) and T005 (W3), yet §2 Risk surface names only settings.json/bridge. Clarify registry ownership.
3. **Shared test file ambiguity:** `hookChainBudget.test.js` is referenced by both T005 (test #9 wiring parity) and T006 (budget/margin/mutation rows). Sequential waves make it safe, but state explicitly that T006 extends T005's file — or split into two files.
4. **Inconsistent `.sh` fallback strategy:** sensitive-data-guard.sh becomes a thin wrapper delegating to the `.mjs` (single source of truth, FR-005) while block-dangerous.sh stays a full duplicate implementation (FR-006) — guaranteed long-term drift between the two deny paths. Unify on thin-wrapper or document why block-dangerous must keep a divergent copy.
5. **Test table thinner than SPEC §11:** telemetry-row-per-module-step (FR-003), sensitive-guard direct CLI mode, and block-dangerous empty/missing-command + pipe-to-shell cases are absent from §4. Confirm tasks inherit the SPEC §11 matrix verbatim, not the reduced §4 summary.

### Round 2 — revision

Round-1 findings applied (planner revision, not a new review):

1. **W3 red boundary fixed:** `chainTimeoutSuffixes.test.js` `SCRIPT_ARG_RE` `.mjs`
   extension moved from TASK-006 → TASK-005 (same commit as the arg swap; T005's
   "only if needed" hedge removed — it is now a required test case). TASK-006 consumes
   the regex read-only.
2. **FAIL_CLOSED ownership resolved:** `hook-chain-runner.mjs` declared in §2 as
   contested with TASK-001 sole writer — it adds `sensitive-data-guard.mjs` /
   `block-dangerous.mjs` to `FAIL_CLOSED_SCRIPTS` in W1, making test #3 passable.
   TASK-005 verifies the set, never edits the runner. SPEC §FR-002 updated to match.
3. **hookChainBudget.test.js single owner:** TASK-006 sole writer; T005's wiring-parity
   tests relocated to `chainWiringModuleSteps.test.js` (PLAN §4 row 9 + §5 updated).
4. **`.sh` fallback unified:** all three `.sh` files become thin wrappers delegating to
   dual-mode `.mjs` (SPEC §FR-004/FR-006 rewritten; TASK-003/004 gained CLI-mode +
   wrapper target files). Rationale: `.mjs` = single source of truth, kills deny-path
   drift; `.sh` wrapper keeps direct/debug + git-revert rollback path.
5. **§4 ↔ §11 aligned:** added rows 11–13 (telemetry row, CLI mode, empty/missing +
   pipe-to-shell) and a note that TASK-* files inherit SPEC §11 verbatim. SPEC §11
   wiring row split to reflect the two test files.

### Round 2

**Issues Found**

All five Round-1 findings verified resolved: (1) `SCRIPT_ARG_RE` `.mjs` update now in
TASK-005/W3 same commit as arg swap — boundary green (§2, §3, §7; SPEC §11); (2)
`hook-chain-runner.mjs` declared TASK-001 sole writer incl. `FAIL_CLOSED_SCRIPTS`
additions in W1, T005 verify-only (§2; SPEC §FR-002); (3) `hookChainBudget.test.js`
TASK-006 sole writer, T005 wiring parity relocated to `chainWiringModuleSteps.test.js`
(§2, §4 row 9; SPEC §11); (4) unified thin-wrapper `.sh` strategy for all three hooks
with deny-path-drift rationale (SPEC §FR-004/005/006, §14); (5) §4 gained rows 11–13 +
SPEC §11 verbatim-inheritance note — matrix coverage confirmed.

Fresh check — Completeness/Consistency/Clarity/Scope: wave deps acyclic, no same-wave
file sharing, contested-file ownership exhaustive, constraints honored (same
order/verdicts/timeouts/telemetry, fail-closed never fail-open, `:N` preserved in
FR-008). One finding:

1. **BLOCKING — release policy gap:** TASK-007 bumps version 2.7.4→2.7.5 but neither
   §7, §6 acceptance, nor SPEC §12 names `npm publish`. Root CLAUDE.md Release Policy
   mandates publish in the same cycle before work counts as done (SPEC §13 "ships via
   ukit update (npm)" implies but does not schedule it). Add explicit publish
   (`npm publish --dry-run` → real publish) to TASK-007 + acceptance criteria.

### Round 3 — findings applied without re-review (loop cap)

- TASK-007 Acceptance Criteria gained explicit `npm publish` + `npm view` parity row (orchestrator executes at R5); satisfies Release Policy. Applied by orchestrator per §P2.5 loop cap (count ≥2 → apply findings, proceed).
