# SPEC — C93 residual hardening

## 1. Problem and context

The C91/C92 sweep closed 39 tasks, but the next-cycle audit identified two surviving install-ledger error paths and one unreachable agent-recovery branch. `src/cli/commands/doctor.js` reads `.claude/ukit/.ukit/install.json` through `readJsonIfExists`, so malformed JSON escapes as a bare `SyntaxError`; `src/core/uninstall.js` catches every read failure and reports `wasInstalled: false`, hiding corruption. `src/core/agentRuntime/recovery.js` first proves `exitStatus` is an integer then compares it to the string `'cancelled'`. The inventory also named router-cache field loss and four unguarded index entry points, but the current tree already contains all six router fields in `.claude/ukit/index/route-task.mjs:5436-5443` and its template twin; `.claude/hooks/skill-router.sh:2893-2900` also has them. Index artifacts are parsed under `readArtifactIfExists` catch guards in `src/index/buildIndex.js:2354-2362` and `template_project/.claude/ukit/index/lib/index-core.mjs:3114-3122`; `scripts/index/refresh-index.mjs:173-187` is guarded too. No speculative rewrite of already-protected callers.

## 2. Goals

- FR-001 and FR-002: corrupt install metadata raises the same typed `InstallMetadataError` (`code: install_metadata_corrupt`) for doctor and uninstall; neither misreports an absent install nor deletes managed files.
- FR-003: remove the impossible recovery cancellation comparison without changing zero/nonzero/missing exit outcomes.
- Preserve existing cross-engine behavior for Claude Code, Codex, and omp; no index/router behavior changes.

## 3. Non-goals

- SO-008 adaptive budgets/model routing, SO-009 prompt-cache/fork/semantic experiments, and live roadmap GO measurement: evidence floor unmet (`TASK-C89-007`, eight qualifying runs versus nine; verdict INCOMPARABLE), and no GO measurement infrastructure.
- Rewriting guarded index parsers or router compaction; current source already covers the audited failure shapes.
- Publishing a release from a planning task. Implementation and shipping are downstream phases.

## 4. User journeys

- Operator runs `ukit doctor` on an installed repo with valid install metadata: diagnostics continue normally. With malformed JSON: doctor raises `InstallMetadataError` naming the metadata path and suggesting restore/remove, instead of a raw syntax exception. Absent metadata continues to mean not installed.
- Operator runs `ukit uninstall` or `ukit uninstall --dry-run`: valid ledger preserves the established ownership checks and removal/preview behavior. Corrupt ledger aborts with the typed metadata error before deletion; absent ledger still reports not installed. Filesystem access errors propagate with their original codes.
- After a crash, reconciliation of a recorded integer exit code still maps 0 to completed and nonzero to failed; missing or string-valued outcomes remain ambiguous and require recovery, never invented cancellation.

## 5. Functional requirements

- FR-001 (doctor metadata): Given `.claude/ukit/.ukit/install.json`, when `runDoctor({ packageRoot, projectRoot, argv, homeDir })` loads it at `src/cli/commands/doctor.js:487`, then use the existing `readInstallMetadata(installMetaPath)` exported from `src/core/metadata.js`; malformed JSON rejects with `InstallMetadataError`, `code === 'install_metadata_corrupt'`, and message containing the path. Missing file returns `null`; valid `files` still drive Codex-adapter diagnostics. Non-parse I/O errors retain their original error/code.
- FR-002 (uninstall metadata): Given the same ledger, when `uninstallUkit({ projectRoot, dryRun = false })` reads it at `src/core/uninstall.js:338`, then use `readInstallMetadata(installMetaPath)` with no catch-all that converts corruption or I/O error to `wasInstalled: false`. Missing ledger alone retains `{ removed: 0, attempted: 0, wasInstalled: false }`; malformed JSON rejects with the same typed error before any deletion. Existing `tool: 'ukit'`, tracked-file and traversal guards stay intact.
- FR-003 (recovery branch): Given `reconcileOwnedOperations(ctx)` with a persisted integer `stateRec.exitStatus`, when `reconcileOne` reaches `src/core/agentRuntime/recovery.js:262-269`, then exit code 0 transitions to completed; any other integer transitions to failed; noninteger or absent exit status continues through recovery_required. Delete the unreachable `exitStatus === 'cancelled'` branch, not the real cancellation handling elsewhere. Journal writes remain idempotent.

## 6. Fullstack scope

### Backend
`src/cli/commands/doctor.js`, `src/core/uninstall.js`, and `src/core/agentRuntime/recovery.js` only. `src/core/metadata.js` already exports the required typed reader; reuse it unchanged.
### Database / schema / migrations
N/A — local filesystem install ledger and operation-state files, no database.
### API contract
N/A — no network API; the JavaScript function contracts are in §5 and §8.
### Frontend UI and state
N/A — CLI diagnostics and uninstall only.
### Integration
CLI `runDoctor`/`runUninstall` call existing core functions. Metadata reader supplies one consistent error contract to install, doctor and uninstall; recovery's journal keeps its current schema.
### Security and permissions
Never infer ownership or remove paths from malformed metadata. Do not swallow EACCES/EIO. Preserve traversal checks and three-engine installed-file compatibility.
### Performance
One ledger read per command as before; no added parse, allocation or scanning on healthy path. Recovery remains constant-time at the exit-status branch.
### Observability / logging
Typed exception remains visible through existing CLI error presentation; no new telemetry or logging.
### Deployment and rollback
No migration or feature flag. Release through normal Git → GitHub Release → npm flow only after executor/reviewer verification; revert these three isolated edits if needed.

## 7. Data model

`install.json` existing JSON object with `tool: 'ukit'` and optional `files` array; absent file is distinct from invalid JSON. `InstallMetadataError` has `name`, `code: 'install_metadata_corrupt'`, and `cause`. Agent operation-state `exitStatus` is an integer process exit code or absent/unknown; the string `'cancelled'` is not a valid integer exit code. No schema alteration.

## 8. API contract

| Function | Input | Result | Error |
|---|---|---|---|
| `readInstallMetadata(installMetaPath)` | absolute file path | parsed object or `null` if ENOENT | typed corruption error; original non-parse I/O error |
| `runDoctor({ packageRoot, projectRoot, argv = [], homeDir })` | CLI context | existing diagnostic output | typed corruption error propagated |
| `uninstallUkit({ projectRoot, dryRun = false })` | project path, boolean | existing result object | typed corruption error propagated before mutation |
| `reconcileOwnedOperations(ctx)` | existing recovery context | report plus journal transitions | existing error contract unchanged |

## 9. UI behavior

N/A — no GUI. CLI's existing normal/no-install output stays unchanged; malformed ledger is surfaced as an actionable typed error, never a false "not installed" success message.

## 10. Edge cases

- Missing `install.json` is not corruption and keeps old no-install behavior.
- An unreadable ledger (EACCES/EIO) must not become `InstallMetadataError` or `wasInstalled: false`.
- Valid JSON with `tool !== 'ukit'` stays rejected by uninstall's ownership guard.
- Exit code 1 or negative integer is failed; exit code 0 completed; string `'cancelled'` or no exit code is ambiguous recovery_required; live owned PID is resumed and never terminalized from the exit code.

## 11. Test matrix

| Area | Cases | Test file |
|---|---|---|
| Doctor | valid, malformed, absent ledger and original I/O error | `tests/cli/doctorCommand.test.js` |
| Uninstall | valid removal/dry run, corrupt preservation, missing or forged ledger, non-parse I/O error | `tests/core/uninstall.test.js` |
| Recovery | exit zero, nonzero, unknown/string, live owned PID; journal idempotence | `tests/core/agentRuntime/recovery.test.js` |

## 12. Acceptance criteria

- [ ] FR-001/FR-002 reject corrupt metadata with the typed error, preserving paths; missing/valid/I/O cases retain specified behavior.
- [ ] FR-003 removes impossible comparison and preserves observed reconciliation states and idempotence.
- [ ] Targeted tests pass; whole-suite regression at wave boundary; no lint/typecheck scripts exist in `package.json`.
- [ ] Existing router six-field cache shape and guarded index parsing remain untouched; mirror byte identity is preserved.

## 13. Migration / upgrade steps

N/A — no data migration. Existing valid ledger is read unchanged; corrupt ledger is intentionally refused until restored or removed by the operator.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|---|---|---|
| Should a corrupt ledger be treated as not installed? | No, throw the existing typed error | Ownership safety and consistent installer behavior. |
| Should all read errors become typed corruption? | No, only `SyntaxError` | `readInstallMetadata` already preserves I/O error identity. |
| Should the string cancellation comparison be replaced with a new cancellation path? | No, delete unreachable branch | No evidence a string exitStatus is valid; other cancellation state remains. |
| Should already-fixed router/index paths be changed anyway? | No, record source-grounded closure in PLAN §2 | Avoid regressing working paths. |

## 15. Review checklist

- [ ] FR-001 → TASK-C93-001; FR-002 → TASK-C93-002; FR-003 → TASK-C93-003.
- [ ] All fullstack layers covered or marked N/A with reason.
- [ ] Same-wave target files and test files disjoint.
- [ ] Queued evidence-gated items retained in INDEX; audit-disproved items explicitly accounted for in PLAN §2.
