# C93 Handoff Plan — residual hardening

## §1 Intent

Close the remaining actionable C91/C92 hardening residuals: doctor and uninstall must distinguish a missing install ledger from corrupt JSON using the already-shipped typed metadata reader, and agent recovery must lose its impossible string comparison while preserving terminal semantics. Success is three independently reviewable tasks with targeted evidence and no invented router/index work. Evidence-gated projects remain queued until prerequisites are met.

## §2 Scope

**In scope:** FR-001 doctor metadata read, FR-002 uninstall metadata read, FR-003 agent recovery dead branch, focused tests in their existing test files. All three tasks are wave 1; their source and test files are disjoint. Existing `src/core/metadata.js` is consumed unchanged.

**Phase-0 disposition:** INDEX has no unfinished task rows (C91/C92 archived as 39/39 approved); no active task files or `docs/TASKS.md` exist; HISTORY and archived C89/C91 records show no resumable leftover. The only pre-existing uncommitted file was `docs/AI_HANDOFF/RUN.md`, the active cursor; preserve it. The audit inventory's router-cache item is **already fixed in this tree**: `.claude/ukit/index/route-task.mjs` and template twin `compactRouteSummary` include `rigor`, `fastPath`, `riskFloor`, `resumable`, `decisionShadow`, `escalationTriggers`; the hook writer contains the same fields. Do not edit these files for a nonexistent delta. The named unguarded triage, resolve-context, build-index and refresh-index parser residual is **also already guarded**: template entry points call `indexCore` readers; `src/index/buildIndex.js` and mirrored `index-core.mjs` catch artifact read/parse errors; direct `scripts/index/refresh-index.mjs` catches JSON parse errors. `query-index.mjs` shares the pattern. This source-grounded closure is not a silent omission.

**Out of scope, still queued in INDEX:** SO-008 adaptive budgets/model routing and SO-009 prompt-cache/fork/semantic experiments, because TASK-C89-007 has only 8 qualifying runs against a floor of 9 and an INCOMPARABLE verdict; no production routing change until live evidence passes. Live roadmap GO-criteria measurement stays queued because measurement infrastructure and sufficient live usage do not yet exist. No release or npm publish is performed by the planner; downstream shipping remains required for a finished patch.

## §3 Approach

Replace `readJsonIfExists(pathConfig.installMetaPath)` in `runDoctor` with existing `readInstallMetadata(pathConfig.installMetaPath)` and its import; replace uninstall's catch-all metadata load with the same reader, keeping the existing missing/forged-ledger return guard. `readInstallMetadata` wraps only SyntaxError as `InstallMetadataError('install_metadata_corrupt')`, preserving nonparse I/O errors and ownership safety. In recovery, simplify integer exit mapping to `exitStatus === 0 ? 'completed' : 'failed'` inside the existing integer guard. Do not introduce a parser/helper, fallback, logging, schema or cancellation interpretation. Alternatives rejected: catching every error as no-install (hides corruption), mapping arbitrary string exitStatus to cancellation (invents a state transition), touching already-guarded router/index paths (regression risk). Three tasks have `Dependencies: none`, source/test ownership is disjoint, wave 1 width is three.

## §4 Test Plan

| Type | Test Name | Expected |
|---|---|---|
| Happy | Doctor valid ledger | Existing diagnostics proceed and Codex tracked paths remain recognized. |
| Edge — corrupt input / regression | Doctor malformed ledger | `runDoctor` rejects with `InstallMetadataError`, code `install_metadata_corrupt`, message names install.json; RED against current `SyntaxError`. |
| Edge — absent input | Doctor no ledger | Existing no-install diagnostics proceed without typed corruption error. |
| Edge — I/O permission | Doctor unreadable ledger | Original filesystem error/code propagates; not mislabeled corruption. |
| Happy | Uninstall valid tracked ledger | Existing preview/removal semantics unchanged. |
| Edge — corrupt input / regression | Uninstall malformed ledger | Both dry-run and real call reject typed corruption error, preserve managed files; RED against current false no-install result. |
| Edge — absent/forged input | Uninstall missing or foreign-tool ledger | `{ removed: 0, attempted: 0, wasInstalled: false }`, zero removals. |
| Edge — I/O permission | Uninstall unreadable ledger | Original filesystem error/code propagates, zero removals. |
| Happy | Reconcile exit 0 | One completed terminal event, second reconciliation remains idempotent. |
| Edge — nonzero boundary | Reconcile exit 1 or -1 | Failed terminal event, never cancelled. |
| Edge — wrong type / ambiguity | Reconcile string `'cancelled'` or absent status | `recovery_required`, no guessed terminal event. |
| Edge — live process | Reconcile owned live PID | Resumes observation, never terminalizes despite stale exitStatus. |

FR-003 is strictly dead-code deletion: its behavioral characterization tests pass before deletion; no truthful RED behavior test exists for unreachable code. Characterize first, delete, rerun. FR-001/FR-002 require real RED→GREEN regressions.

## §5 Verification

`package.json` defines `test` and `test:release-core` but **no lint or typecheck script**. `yarn.lock` exists; use these defined commands, not a guessed lint command. Targeted tests according to `.cache/index/tests-map.json`:

```bash
yarn test tests/cli/doctorCommand.test.js tests/cli/hookChainDoctor.test.js tests/core/permissionDoctor.test.js tests/core/unattendedDoctor.test.js
yarn test tests/core/uninstall.test.js tests/cli/uninstall.test.js
yarn test tests/core/agentRuntime/recovery.test.js
```

At the wave boundary, the orchestrator runs `yarn test` for the full regression net required by handoff RULES §Test selection. CLI smoke uses a disposable temp project; recovery's on-disk journal scenario is exercised by its targeted test. Doctor/uninstall commands are common to Claude Code, Codex and omp; no engine-specific payload or generated mirror file changes.

## §6 Acceptance

- [ ] TASK-C93-001: malformed ledger causes typed doctor error; valid, absent and nonparse I/O cases retain contracts.
- [ ] TASK-C93-002: malformed ledger aborts uninstall before deletion in real and dry-run modes; valid, absent/forged and I/O cases retain contracts.
- [ ] TASK-C93-003: unreachable cancellation comparison removed; zero, nonzero, unknown and live-process reconciliation results remain correct/idempotent.
- [ ] Each task's focused tests and wave-boundary `yarn test` pass; tests written/characterized before edits.
- [ ] No same-wave target-file overlap, no router/index churn, no changed template twin, no user content deleted.
- [ ] Reviewer approves; downstream Git push → GitHub Release → npm publish and parity verification occur before the patch is called shipped.

## §7 Global Constraints

- Node `>=20`; retain existing Vitest/yarn toolchain; no new dependencies.
- Preserve `InstallMetadataError` name/code/cause and ownership/traversal security checks.
- Keep `.claude/` and `template_project/.claude/` mirrors byte-identical wherever changed; neither is changed this cycle.
- Support Claude Code, Codex and omp with shared core behavior; no engine-specific hook requirement.
- No added healthy-path heap work, schema migration or unrequested telemetry.

## Planner Self-Audit

Checklist: 14/14 pass for planned behavior and source-grounded dispositions.
Fixed during audit: corrected stale audit path `.claude/ukit/runtime/skill-router.mjs` to actual `.claude/ukit/index/route-task.mjs`, excluded router/index work already present, separated disjoint test owners.
Known gaps: C89 evidence floor and roadmap GO measurement remain queued, not safely implementable from current live data. FR-003 has no failing-before behavior test because removed branch is unreachable; characterization and static reviewer inspection cover it.

## Planner Report
PLANNER_MODEL: unic/bao-opus

PLAN_REVIEW: Approved by unic/bao-opus

## Plan Review Log

### Round 1 — 2026-09-29 · unic/bao-opus
Status: Approved

COMPLETENESS:
  - none
CONSISTENCY:
  - none
CLARITY:
  - none
SCOPE:
  - none
YAGNI:
  - none

NOTES: FR-001–003 trace to disjoint wave-1 tasks with required test cases, interfaces, and verification. Already-resolved audit items and evidence-gated backlog have explicit dispositions; no implementation-blocking gap found.
