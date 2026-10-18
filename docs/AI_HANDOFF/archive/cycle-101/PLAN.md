# PLAN — C101: Drain queued Q-C98 work safely

## 1. Intent

C98 shipped telemetry consumer contracts but left Q-C98-1..4 queued. Repository investigation found:
- Q-C98-1: usage capture rows are `HOST_TRANSCRIPT`, not authenticated provider reports; the route adapter only accepts category values marked `PROVIDER`.
- Q-C98-2: `recordSubagentUsage` had no production caller.
- Q-C98-3: provider/model identity, pricing and cache-ratio semantics lack an authenticated source and a separate privacy review.
- Q-C98-4: repo-root rendered `CLAUDE.md`/`AGENTS.md` could drift without an explicit read-only parity check.

## 2. Scope

Implemented Q-C98-2 and Q-C98-4. Q-C98-1 and Q-C98-3 remain blocked on provider-authenticated data and privacy review; initial false-provenance bridge was fully removed. No install overwrite, schema change, dependency, version bump, release, tag move, or publish.

## 3. Approach

- Supervisor calls `recordSubagentUsage` on terminal completion and cancellation after span close, under existing exactly-once state, consuming only typed `op.spec` fields.
- Parity CLI re-renders source root instructions read-only and byte-compares root targets. `--parity-root` only redirects comparison paths for fixtures.
- Provider data stays blocked until authenticated provenance and category mapping exist.

## 4. Test Plan

| Area | Cases | Expected |
|------|-------|----------|
| Supervisor | terminal, missing inputs, cancellation, stage off | exactly one typed record where enabled; no recorder calls when off |
| Parity | clean CLI, seeded byte drift, missing target, BOM/CRLF, invalid flag pairing | accurate parity result; drift exit 1; bad flag usage exit 2 |
| Render regression | `yarn docs:render:check` | exit 0 |

## 5. Verification

- `yarn test tests/core/agentRuntime/supervisor.test.js tests/core/agentRuntime/flagOffSupervisor.test.js` — 30/30 passed.
- `yarn test tests/consistency/installedInstructionParity.test.js` — 6/6 passed.
- `node scripts/docs/render-instructions.mjs --parity` — `PARITY OK 2 files`.
- `yarn docs:render:check` — exit 0.
- Independent review `unic/unic-smart` approved TASK-C101-002 and TASK-C101-003 with minor findings; reviewer models differed from executors.

## 6. Final disposition

- TASK-C101-001 / Q-C98-1: blocked; `HOST_TRANSCRIPT` cannot satisfy provider-authenticated `PROVIDER` category semantics. No bridge code remains.
- TASK-C101-002 / Q-C98-2: `approved_minor`.
- TASK-C101-003 / Q-C98-4: `approved_minor`.
- Q-C98-3: blocked; exact external prerequisites are in SPEC §14.
- No full release gate or ship chain was requested or run; no package version changed.
