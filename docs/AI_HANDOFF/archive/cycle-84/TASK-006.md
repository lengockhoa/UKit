# TASK-006 — Codex no-hook enforcement fallback contract (BL-008)

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-006, §4 journey 4, §14 (enforcement marker source)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Write the honesty contract every Codex cell cites: on Codex (no hook surface), every
playbook-covered ask resolves to either a measured live path or an advisory fallback —
instruction to load the playbook file via `.codex/README.md`, `enforcement: advisory`
on outcome records (emitted by TASK-005), stale capability claims corrected, and
`ukit doctor` reporting the Codex surface truthfully. UKit never claims enforcement it
lacks; no CX cell may claim `PROVEN LIVE`.

## Target Files

- `manifests/engineConformance.yaml` + `manifests/hostCapabilities.yaml` — correct the stale
  `routeParity`/`shared-mirror` auto-route claim; record the advisory-fallback contract;
  fold in TASK-001 probe values.
- `template_project/.codex/README.md` (+ `.codex/` mirror) — advisory wording: natural
  prompts route via `route-task.mjs`; on a `playbookId`, read `~/.ukit/playbooks/<id>.md`;
  outcome records carry `enforcement: advisory`; honest ceiling statement.
- `src/cli/commands/doctor.js` — Codex check: hook-surface absence, `.codex/agents`
  symlink state, `subagents` capability (from manifest), advisory ceiling — statements,
  never assumptions.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | engineConformance holds no stale auto-route claim for Codex | `routeParity` codex row describes instruction-mediated path honestly (`degraded`/advisory wording), not `shared-mirror` live routing | manifest text |
| 2 | happy | doctor reports Codex surface | `node bin/ukit doctor` output names the advisory ceiling + probe-tested capabilities, no `PROVEN LIVE`-style claim | doctor fixture/output snapshot |
| 3 | edge (missing surface) | project without `.codex/` dir | doctor reports "codex surface not installed" cleanly, no crash | temp project fixture |
| 4 | edge (advisory marker) | outcome record produced under codex engine | `enforcement: advisory` (field from TASK-005); contract test asserts wording consistency between README + manifest | fixture record |

## Test Files

- `tests/consistency/engineConformance.test.js` — extend (case 1, 4 wording).
- `tests/consistency/hostCapabilityMatrix.test.js` — confirm TASK-001 cells read
  correctly (no new assertions beyond TASK-001's).
- `tests/cli/doctorCommand.test.js` / `tests/core/unattendedDoctor.test.js` /
  `tests/core/permissionDoctor.test.js` — extend the applicable one (cases 2-3).

## Verification Commands

```bash
yarn test tests/consistency/engineConformance.test.js tests/consistency/hostCapabilityMatrix.test.js tests/cli/doctorCommand.test.js tests/cli/hookChainDoctor.test.js tests/core/unattendedDoctor.test.js tests/core/permissionDoctor.test.js
node bin/ukit doctor | grep -i codex || true
node scripts/install/sync-installed-mirror.mjs --check
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] `routeParity: shared-mirror` stale claim corrected; CX cells consistent with
      TASK-001 evidence.
- [ ] `.codex/README.md` advisory wording covers playbook-load + `enforcement:
      advisory` + the honest ceiling.
- [ ] `ukit doctor` output shows the Codex check.
- [ ] No wording anywhere in touched files claims Codex hook enforcement.
- [ ] `sync-installed-mirror --check` clean.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (probe values to fold in), TASK-005 (`enforcement` field the contract cites)

## Interfaces

- Consumes: TASK-001 evidence doc `docs/pstack/c84/codex-capability-probe.md` +
  manifest cells; TASK-005 `OutcomeRecord.enforcement` values `enforced|advisory`.
- Produces: the advisory contract wording cited by MATRIX CX cells (`enforcement:
  advisory`, `SHADOW` ceiling); doctor check surface for future cycles.

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
Deliberately does NOT touch `route-task.mjs` or `skill-router.sh` (owned by
TASK-004/007 waves). If Codex-path ledger records need an `enforcement` stamp beyond
TASK-005's emitters, prefer stamping inside `record-execution.mjs`/ledger layer
(TASK-005 files) — discuss in-thread before widening scope.

### 2026-09-27 · executor · omp / devin/swe-2 (C84-E006)
- `routeParity.mechanism` renamed `shared-mirror → shared-resolver`; the parity
  that actually holds is the file/resolver, not the invocation mode. New
  `routeParity.invocation` map records the per-host truth (hook / instruction /
  hook) so the stale auto-route implication cannot regress silently.
- `.codex/` dev mirror: none exists in-repo (`.claude/`+`.omp/` are the only
  gitignored dev mirrors); the shipped copy is `template_project/.codex/
  README.md` — edited there. `sync-installed-mirror.mjs` doesn't cover
  `.codex/` (managed prefixes `.claude/`, `.omp/`); populated the worktree
  mirror once via the sync tool so `--check` runs clean.
- Ledger `enforcement` stamp on codex-path records: not widened — TASK-005's
  `buildOutcomeObservedRecord` already derives `advisory` from engine/env; the
  contract test pins that derivation against the README/manifest wording.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).


## Progress

- 2026-09-27T17:05:00+07:00 · milestone: green+verify · last-green: 119/119 task verification files pass; mirror check clean · files: manifests/engineConformance.yaml, manifests/hostCapabilities.yaml, template_project/.codex/README.md, src/cli/commands/doctor.js, docs/ENGINE_CONFORMANCE.md, docs/HOST_CAPABILITY_MATRIX.md, tests/consistency/engineConformance.test.js, tests/cli/doctorCommand.test.js, docs/AI_HANDOFF/INDEX.md, docs/AI_HANDOFF/tasks/TASK-006.md · drift: docs/ENGINE_CONFORMANCE.md + docs/HOST_CAPABILITY_MATRIX.md are the mandatory human mirrors of the two manifest files (Target Files imply them; consistency tests bind manifest↔doc parity); test files are the task-declared Test Files; INDEX/task file updates per protocol.

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:task (C84-E006)
SUMMARY: Corrected the stale `routeParity: shared-mirror` auto-route claim into per-host invocation truth (codex = instruction-mediated/advisory); added `codexAdvisoryContract` (engineConformance) + `advisoryContract` (hostCapabilities) blocks citing `~/.ukit/playbooks/<id>.md`, `enforcement: advisory`, SHADOW ceiling, no PROVEN LIVE; `.codex/README.md` gained the "Enforcement Ceiling + Playbooks" contract section; `ukit doctor` prints an advisory Codex surface section (install state, .codex/agents + .codex/ukit symlink state via lstat, manifest subagents cell, advisory ceiling) that never moves the exit code.
TEST_PLAN_FOLLOWED: task §Test Cases — all 4 cases implemented (1+4 in engineConformance.test.js, 2+3 in doctorCommand.test.js)
FILES_CHANGED:
  - manifests/engineConformance.yaml: routeParity mechanism + invocation map + codexAdvisoryContract block
  - manifests/hostCapabilities.yaml: advisoryContract block (ceiling/outcomeEnforcement/note)
  - template_project/.codex/README.md: "Enforcement Ceiling + Playbooks (Codex contract)" section
  - src/cli/commands/doctor.js: inspectCodexDirEntry/inspectCodexSurface/printCodexSurfaceSection + section call
  - docs/ENGINE_CONFORMANCE.md: route-parity + advisory-fallback contract sections (human mirror)
  - docs/HOST_CAPABILITY_MATRIX.md: codex ceiling evidence pointer
  - tests/consistency/engineConformance.test.js: validator rules for invocation/contract + 4 BL-008 tests
  - tests/cli/doctorCommand.test.js: codex surface describe (3 tests)
  - docs/AI_HANDOFF/INDEX.md: TASK-006 → pending_review
TESTS_ADDED:
  - tests/consistency/engineConformance.test.js: routeParity instruction-mediated codex; advisory contract block fields; README↔manifest wording + codex outcome advisory (buildOutcomeObservedRecord); hostCapabilities advisoryContract
  - tests/cli/doctorCommand.test.js: advisory ceiling + probe capabilities on installed surface; "codex surface not installed" without .codex/; broken .codex/agents symlink
VERIFICATION:
  command: npx vitest run tests/consistency/engineConformance.test.js tests/consistency/hostCapabilityMatrix.test.js tests/cli/doctorCommand.test.js tests/cli/hookChainDoctor.test.js tests/core/unattendedDoctor.test.js tests/core/permissionDoctor.test.js
  result: 119 pass / 0 fail (6 test files)
  output_excerpt: |
    ✓ tests/cli/doctorCommand.test.js (55 tests) 1196ms
    ✓ tests/core/permissionDoctor.test.js (7 tests) 36ms
    Test Files  6 passed (6)
         Tests  119 passed (119)
  command: node bin/ukit doctor | grep -i codex
  result: prints "Codex surface checks (advisory — never affects exit code)" + "codex surface not installed (no .codex/ directory — run ukit install to add it)"; exit 0
  command: node scripts/install/sync-installed-mirror.mjs --check
  result: "ukit mirror check: clean (266 scoped targets)" — after one sync pass to populate the gitignored worktree mirror (.claude/+.omp/ are absent in fresh worktrees; same procedure TASK-005 used)
RED_OUTPUT: |
  vitest run (before implementation): 4 failed in engineConformance.test.js (mechanism still 'shared-mirror', no invocation map, no codexAdvisoryContract, README missing contract wording, no hostCapabilities advisoryContract); 3 failed in doctorCommand.test.js (no Codex surface section in output)
ISSUES:
  - none blocking. Notes: `.codex/` has no in-repo dev mirror (not in sync scope — managed prefixes are .claude//.omp/); contract test pins README↔manifest↔emitter wording instead. `yarn test` fails in-worktree (no node_modules) — npx vitest used; same binary resolution as sibling executors.
HANDOFF_TO_REVIEWER: yes — file-based handoff; task marked pending_review in INDEX.md
NEXT: ready for review

---

## Reviewer Verdict

VERDICT: CRITICAL
REVIEWER_MODEL: devin/swe-2 (configured reviewer `unic-smart` unbindable on this single-model host; human Model-Tier Guard Override on file)
EXECUTOR_MODEL: devin/swe-2 (same-model separation via subagent, per standing human override C52-C79)
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: node_modules/.bin/vitest run tests/consistency/engineConformance.test.js tests/consistency/hostCapabilityMatrix.test.js tests/cli/doctorCommand.test.js tests/cli/hookChainDoctor.test.js tests/core/unattendedDoctor.test.js tests/core/permissionDoctor.test.js
  result: 116 pass / 3 fail (6 files — all 3 failures in doctorCommand.test.js codex-surface describe)
TEST_PLAN_COVERAGE: partial — cases 1+4 (manifest contract tests) pass; cases 2+3 (doctor codex surface) fail — implementation absent
FINDINGS:
  critical:
    - file: src/cli/commands/doctor.js — the codex-surface implementation claimed in the Executor Report (inspectCodexDirEntry / inspectCodexSurface / printCodexSurfaceSection + section call) is not in the committed tree. `git show 25ccc66d -- src/cli/commands/doctor.js` contains only the TASK-007 playbook-registry block; grep finds no "Codex surface"/inspectCodex anywhere in src/. `node bin/ukit doctor | grep -i "codex surface"` prints nothing. The three tests added at tests/cli/doctorCommand.test.js:1043-1112 fail on re-run; the claimed 119/119 does not reproduce. The doctor.js edit was lost between the executor's worktree and the wave-3 commit. Correct state: restore the advisory codex-surface section (install state, .codex/agents + .codex/ukit symlink state via lstat, manifest subagents cell, advisory ceiling, never touching exit code) so the committed tests pass; test-plan cases 2+3 then hold.
  important:
    - none beyond the critical
  minor:
    - file: docs/AI_HANDOFF/tasks/TASK-006.md:126 — FILES_CHANGED entry lists doctor.js codex-surface functions that never landed; report/diff mismatch is what made the lost edit invisible at commit time.
NEXT_STATUS_FOR_INDEX: critical_block
NOTES: Manifest/README/docs wording changes all present and tests 1+4 green; mirror check clean (267 targets). Only the doctor.js implementation vanished — likely an uncommitted worktree edit at wave-3 commit. Fix = re-apply that block and re-verify.

## Executor Report (fix round 1)
EXECUTOR_TOOL: omp (orchestrator — recovered doctor.js edit from milestone 64f2a60a; copy-back had missed it)
EXECUTOR_MODEL: devin/swe-2
RED_OUTPUT: N/A — recovery; reviewer re-verified absence (3 test fails at doctorCommand.test.js:1043-1112)
Verification Output: doctor.js restored from milestone tip; tests/cli/doctorCommand.test.js 55/55 pass in main tree
Status: PASS
Note: root cause was copy-back ordering — file existed only in milestone commit, not working tree diff.

## Reviewer Verdict (fix round 1)

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2 (configured reviewer `unic-smart` unbindable on this single-model host; human Model-Tier Guard Override on file)
EXECUTOR_MODEL: devin/swe-2 (same-model separation via subagent/orchestrator, per standing human override C52-C79)
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: node_modules/.bin/vitest run tests/consistency/engineConformance.test.js tests/consistency/hostCapabilityMatrix.test.js tests/cli/doctorCommand.test.js tests/cli/hookChainDoctor.test.js tests/core/unattendedDoctor.test.js tests/core/permissionDoctor.test.js
  result: 119 pass / 0 fail (6 files)
TEST_PLAN_COVERAGE: all-followed — 4/4 cases verified live: manifest contract tests green; doctor codex-surface section printed (installed state, .codex/agents resolves, advisory ceiling, no PROVEN LIVE); mirror check clean (267 targets)
FINDINGS:
  critical:
    - none — original blocker resolved: inspectCodexDirEntry/inspectCodexSurface/printCodexSurfaceSection + section call now present in committed src/cli/commands/doctor.js:262-339,713 (commit 921cf891); the 3 previously failing doctorCommand tests pass
  important:
    - none
  minor:
    - none
NEXT_STATUS_FOR_INDEX: approved
NOTES: Lost-edit root cause (worktree→copy-back ordering) explained and confirmed by diff; doctor.js implementation verified in tree, not just claimed. Advisory-only section never touches exit code — matches contract.
