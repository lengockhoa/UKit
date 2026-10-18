# SPEC — C101: Drain queued Q-C98 work safely

## 1. Problem and context

C98 shipped telemetry consumer contracts but left Q-C98-1..4 queued. Repository investigation found:
- Q-C98-1: usage capture rows are `HOST_TRANSCRIPT`, not authenticated provider reports; the route adapter only accepts category values marked `PROVIDER`.
- Q-C98-2: `recordSubagentUsage` had no production caller.
- Q-C98-3: provider/model identity, pricing and cache-ratio semantics lack an authenticated source and a separate privacy review.
- Q-C98-4: repo-root rendered `CLAUDE.md`/`AGENTS.md` could drift without an explicit read-only parity check.

## 2. Goals

- Implement a production `recordSubagentUsage` caller at the supervisor's exactly-once terminal boundary.
- Add a read-only render parity CLI and regression tests for clean, drifted, missing and byte-format-different root instructions.
- Disposition Q-C98-1 and Q-C98-3 honestly; never fabricate provider provenance or identity.

## 3. Non-goals

- Q-C98-1 provider bridge is blocked; no host transcript values may be relabeled `PROVIDER`.
- Q-C98-3 identity/pricing/cache-ratio implementation is blocked pending provider data and privacy review (§14).
- No `usage-capture.mjs` changes, ledger schema change, installer overwrite, release/tag/npm, version bump, or new dependency.

## 4. User journeys

- Supervisor child operation completes/cancels; telemetry emits one `subagent.usage` record using typed `op.spec` values. Missing values remain empty/null; stage-off records nothing.
- Maintainer runs `node scripts/docs/render-instructions.mjs --parity`; equal bytes yield `PARITY OK`, drift yields each `DRIFT <path>` and exit 1. The check never writes files.
- Usage telemetry remains host-transcript-only until an authenticated provider source exists; no provider-category claim is made.

## 5. Functional requirements

- **FR-101-01 — BLOCKED (Q-C98-1):** available rows have `provenance: HOST_TRANSCRIPT`; no supported provider-authenticated usage source/category mapping exists. No bridge, stop-hook call, ledger `model` field, or producer test remains. Re-open only with a supported authenticated source and documented category semantics.
- **FR-101-02 — supervisor usage caller:** `src/core/agentRuntime/supervisor.js` calls `recordSubagentUsage` after span close on terminal completion and cancellation, guarded by existing exactly-once state. It consumes only `op.spec.subagentUsage` and `op.spec.parentRunId`; absent data is not fabricated. Existing telemetry stage remains the only gate; stage-off is a typed no-op.
- **FR-101-03 — render parity:** `--parity` renders from the repo's canonical sources without writing and byte-compares root `CLAUDE.md`/`AGENTS.md`. It reports `DRIFT <relative path>` for each mismatch and exits 1; otherwise `PARITY OK <n files>` and exit 0. `--parity-root <dir>` changes only comparison target paths for fixtures; it never changes the source/layout root. Existing `--write`/`--check` behavior remains unchanged.

## 6. Fullstack scope

### Backend
- `src/core/agentRuntime/supervisor.js` plus supervisor and flag-off tests.
- `scripts/docs/render-instructions.mjs` plus `tests/consistency/installedInstructionParity.test.js`.
- No database, schema, runtime template, or installed mirror changes remain.

### API / UI
- No HTTP API or UI. CLI behavior is defined in FR-101-03.

### Integration and safety
- Supervisor uses the existing telemetry emitter and stage gate.
- Parity uses existing `renderInstructionsFromDisk({repoRoot, write:false})`; no install, write, or normalization.
- Self-install ownership protection for root instruction files remains unchanged.

### Performance / rollback
- Parity is opt-in and bounded to two root files. Supervisor stage-off behavior is unchanged.
- No migration or deployment setting. Revert the code commit to roll back.

## 7. Data model

- Existing capture rows retain `provenance: HOST_TRANSCRIPT`; they are not provider-authenticated and are not forwarded to `ledger.model`.
- Exec-ledger schema remains unchanged.
- Supervisor uses the existing `subagent.usage` record schema.

## 8. API contract

- CLI: `node scripts/docs/render-instructions.mjs --parity [--parity-root <dir>]`.
- No network endpoints or new exports.

## 9. UI behavior

N/A — no UI.

## 10. Edge cases

- Supervisor stage off: no recorder traffic; absent usage inputs remain empty/null; cancellation emits once.
- Missing parity target and byte drift (including BOM/CRLF) are mismatches, not silently skipped.
- `--parity-root` without a value exits 2; fixture roots do not alter render source root.
- Host transcript data stays `HOST_TRANSCRIPT`, regardless of optional model/provider-looking strings.

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| Supervisor | terminal success, absent inputs, cancellation exactly-once, stage-off zero recorder calls | `tests/core/agentRuntime/supervisor.test.js`, `tests/core/agentRuntime/flagOffSupervisor.test.js` |
| Parity | clean CLI; seeded byte drift and missing target via CLI; helper drift; BOM/CRLF | `tests/consistency/installedInstructionParity.test.js` |
| Render regression | template `--check` remains green | `yarn docs:render:check` |
| Provider bridge | blocked; no provider source exists, so no synthetic provider test or implementation is retained | N/A |

## 12. Acceptance criteria

- [x] Q-C98-1 blocked without mislabeling `HOST_TRANSCRIPT`; no producer code remains.
- [x] Q-C98-3 blocked with explicit provider/privacy prerequisites in §14.
- [x] FR-101-02 tests pass and independent review is APPROVED-WITH-MINOR.
- [x] FR-101-03 tests pass, CLI clean parity and drift paths are verified, and independent review is APPROVED-WITH-MINOR.
- [ ] Cycle docs are synchronized and archived; RUN cursor is closed after final verification.

## 13. Migration / upgrade steps

None. No schema, config, or installed runtime change is retained.

## 14. Open questions and chosen defaults

| Question | Status / default | Unblock evidence |
|----------|------------------|------------------|
| Q-C98-1: provider usage producer? | **Blocked.** Current source is `HOST_TRANSCRIPT`; it cannot satisfy `source:'PROVIDER'`. | Supported provider-authenticated source plus documented field-to-category mapping. |
| Q-C98-3: provider/model identity, price and cache ratios? | **Blocked.** No verified provider source; no separate privacy approval. | Authenticated usage/pricing/cache contract; written privacy review for identity storage; owner approval of storage location. |
| Q-C98-4: root instructions may drift because they are gitignored? | Solved with read-only parity check; installer overwrite policy stays unchanged. | N/A |

## 15. Review checklist

- [x] No fabricated provider identity, pricing, cache semantics, or provenance.
- [x] Supervisor and CLI behaviors have consumer-visible tests.
- [x] Parity compares bytes and never writes.
- [x] Outstanding external prerequisites remain visible as blocked rather than silently dropped.
