// observability-emit.mjs — TASK-003 (FR-003, BL-005) in-proc chain step.
//
// Thin entry the hook-chain-runner loads for the SessionStart /
// session_start chains. All behavior lives in the parity-locked emit
// module under ukit/runtime/ so the same record writer is importable by
// TASK-005's terminal emitters and this step stays a one-line delegate.
//
// Advisory end-to-end: runHook always returns { code: 0 } — a telemetry
// fault can never block or delay session start. Listed FIRST in the chain
// so the `execution.started` record lands before any slow .sh member can
// exhaust the chain budget (a timeout further down would silently skip a
// trailing emit step).
//
// Deadline contract: the chain runner passes `deadlineMs` into runHook and the
// emit module bounds every write by it (HOOK_DEADLINE_MS fallback), so this
// thin entry needs no watchdog of its own.

export { runHook } from '../ukit/runtime/observability-emit.mjs';
