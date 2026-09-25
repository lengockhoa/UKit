# PLAN — C67 decision-first-runtime G5 (DR-07/08 adapters/context/quality)

## 1. Intent and scope

Implement the G5 slice on top of G1 contract/eventStore/artifacts, G4
vmEngine, and the existing verification plan + execution-ledger evidence
surface: semantic output adapters (generic shell + Vitest — selected by
measured usage per DR-FR10, not Pytest-by-default), a bounded context
compiler reusing `resolveContext` + memory `eligible()` read policy, a
deterministic completion-evidence evaluator that can never emit a fabricated
PASS, and a pure shadow quality-comparison harness measuring
agreement/disagreement against recorded ledger verdicts. omp host surface
only per `inventory/g0-verdict.md`. `off` default via pinned
`decisionRuntime.adapters|context|completion|quality` keys. Baseline:
package 3.0.8, main @ 77b58df4.
Non-goals per SPEC §3: no G6 optimization, no G7 delivery, no ledger/Stop
edits, no SQLite, no new memory engine, no additional tool profiles.

## 2. Approach and file ownership

New modules under `src/core/agentRuntime/` beside G1/G4 files:

- `adapters.js` — pure `adaptOutput`: stream/chunks → bounded
  `SemanticEvent[]` validated by G1 `validateSemanticEvent`; two profiles
  (`generic`, `vitest`); parse fallback marker; oversize/raw content →
  G1 `artifacts.js` refs only. No I/O beyond the injected artifact store.
- `context.js` — pure `compileRuntimeContext`: frozen `BoundedContext` with
  included/omitted provenance; hard byte budget including framing; memory
  items gated by `src/core/memory/policy.js` `eligible()`; unverified
  records labeled, never injected as instruction.
- `completionGate.js` — pure `evaluateCompletionEvidence`: requirements ×
  checks × operationRefs → frozen `CompletionVerdict` with the precedence
  FAILED > FIX_REQUIRED > MORE_EVIDENCE > PASS (SPEC §4). Consumes the
  ledger verdict shape read-only; no model call, no ledger write.
- `qualityComparison.js` — pure `runQualityShadow`: replays recorded
  fixtures through the gate + recorded ledger results; counts agreements,
  stricter/looser disagreements, false-pass blocks, unverifiable rows. No
  spawns, no model, no writes (queued SPEC §13).
- `runtimeConfig.js` — add the four pinned stage keys in the existing
  `decisionRuntime` per-key validation loop.

## 3. Waves (≤2 parallel)

| Wave | Tasks | Ownership |
|---|---|---|
| W1 | TASK-001 (adapters.js: generic+vitest profiles, contract-valid events, artifact refs, no raw wholesale output) + TASK-002 (context.js: bounded context compiler, provenance/omission labels, eligible() gate) | TASK-001 owns `src/core/agentRuntime/adapters.js` + `tests/core/agentRuntime/adapters.test.js`; TASK-002 owns `src/core/agentRuntime/context.js` + `tests/core/agentRuntime/context.test.js` — disjoint files, pure modules, parallel-safe |
| W2 | TASK-003 (completionGate.js: CompletionVerdict evaluator, ledger read-only bridge) + TASK-004 (qualityComparison.js shadow harness + `decisionRuntime.{adapters,context,completion,quality}` flag wiring + parity) | TASK-003 owns `src/core/agentRuntime/completionGate.js` + `tests/core/agentRuntime/completionGate.test.js`; TASK-004 owns `src/core/agentRuntime/qualityComparison.js` + `src/core/runtimeConfig.js` diff + `tests/core/agentRuntime/qualityShadow.test.js` + `tests/core/agentRuntime/flagOffG5.test.js` — disjoint |

W2 ordering: TASK-003/004 consume only the frozen SPEC §4 shapes plus
already-merged G1 contract and the ledger's `evaluateCompletion` result
shape — they build fixtures literally and are parallel-safe with W1 and
each other. TASK-003 does not import adapters/context; TASK-004's harness
imports `completionGate` only for the gate under test — it may stub it if
W2 concurrency requires, but since both land in the same wave boundary the
real import is preferred and the file-ownership split stays disjoint
(`completionGate.js` is TASK-003's, `qualityComparison.js` TASK-004's).

## 4. Test plan (TDD)

Each task: ≥1 happy + ≥2 distinct edges, named test files, RED→GREEN with
real `RED_OUTPUT`. Location: `tests/core/agentRuntime/` (G1–G4 convention).
Full `yarn test` at wave boundary. Lint/typecheck: N/A (no scripts).
No real sleeps >50 ms; streams are in-memory fixture chunks; the "1GB" edge
is exercised via a capped synthetic stream that proves the size bound and
artifact-ref path — not literal gigabytes.

G5 fault matrix (SPEC §5): malformed vitest output → generic fallback +
`parse_fallback`; unknown tool → generic profile; oversize output →
`safePayload` ≤ 32 KiB, raw bytes only via artifact ref; secret-shaped line
absent from emitted events; over-budget context → omissions listed, hard cap
never exceeded; ineligible memory record excluded; unverified memory labeled
not instructed; exit-0 + unproven requirement → `MORE_EVIDENCE`; failed
check + positive model judgment → `FIX_REQUIRED`/`FAILED`, no override;
shadow fixture where ledger released and evidence fails → counted
`falsePassBlocks`, not silently agreed; flags absent/malformed → `off`,
zero new writes.

## 5. Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/adapters.test.js tests/core/agentRuntime/context.test.js
yarn vitest run tests/core/agentRuntime/completionGate.test.js tests/core/agentRuntime/qualityShadow.test.js tests/core/agentRuntime/flagOffG5.test.js
yarn vitest run tests/core/agentRuntime/ tests/decision/   # regression over G1–G4
yarn test   # wave boundary
```

## 6. Acceptance criteria

- Adapters: vitest pass/fail fixtures → exact structured counts + artifact
  ref; malformed/unknown → generic fallback; no event carries raw output
  > `MAX_SAFE_PAYLOAD_BYTES`; no fabricated `passed` on indeterminate parse.
- Context: byte budget includes metadata/framing and is never exceeded;
  omitted items listed with source/reason; `eligible()`-rejected records
  excluded; unverified memory labeled, never as instruction.
- Completion gate: `evaluateCompletionEvidence` distinguishes passed /
  missing / failed / unproven requirements; any failed check or unmet
  requirement blocks PASS even with positive model judgment (no-override
  proven by test); ledger surface consumed read-only — `git diff` on
  `execution-ledger.mjs` = empty.
- Quality shadow: deterministic counts on recorded fixtures; disagreement
  kinds typed (`stricter`/`looser`/`falsePassBlocks`/`unverifiable`); zero
  side-effecting replays.
- Flags: four pinned keys, `off` default, malformed → `off`; `off` → zero
  behavior change.
- Reviewer verdict APPROVED / APPROVED-WITH-MINOR per task; no task reports
  PASS without exercised verification (SPEC §6).

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/executor
tier separation is structurally unavailable; standing human-approved override
on record for C52–C66 (same host). Reviewer must still independently re-run
Verification Commands and refuse rubber-stamping.

## Planner Report

PLANNER_MODEL: devin/swe-2

## Planner Self-Audit

Checklist: scope = G5 only (no G6/G7); omp-scoped per G0; parser choice is
usage-baseline (Vitest — inventory baselines are vitest invocations), not
Pytest-by-default; raw output never wholesale (32 KiB cap + artifact refs);
no fabricated PASS (indeterminate → generic/`MORE_EVIDENCE`, never `passed`);
completion gate no-override proven by test; quality harness is pure replay,
no side-effecting duplicate commands; four pinned flags `off` default;
waves ≤2 with disjoint file ownership; every task has happy + ≥2 distinct
edges + named test files + verification commands; override block present.

## Plan Review

REVIEWER_MODEL: devin/swe-2 · DATE: 2026-09-25 · VERDICT: **APPROVED-WITH-MINOR**

Findings (no blockers):
- Coverage: DR-07/08 fully covered — generic + one usage-baseline selected parser
  (Vitest, justified against DR-FR10/Pytest-by-default trap), bounded context with
  provenance/omission labels + `eligible()` gate, deterministic completion
  (indeterminate never `passed`; failed check blocks PASS even with positive
  `modelJudgment` — test-proven, TASK-003 case 4), shadow comparison with
  measured `falsePassBlocks` and pure replay (no spawns/model/writes).
- Waves/deps: W1 ∥, W2 ∥ with disjoint file ownership; TASK-003↔TASK-004 coupled
  only via frozen SPEC §4 `CompletionVerdict` — parallel-safe, plan §3 reasoning
  correct. All referenced owners exist: `contract.js` (`validateSemanticEvent`,
  `TERMINAL_STATES`/`isTerminal`), `artifacts.js`, `memory/policy.js eligible`,
  `runtimeConfig.js` per-key validation loop at line ~766, ledger at
  `template_project/.claude/ukit/runtime/execution-ledger.mjs` (read-only).
- Acceptance testable; Verification Commands runnable (`yarn vitest` targets +
  wave-boundary `yarn test`; `git diff --exit-code` ledger check is a real,
  verifiable command). No fabricated-pass path: SPEC §6 exercised-verification
  rule + indeterminate→never-`passed` covered by tests. Model-Tier Guard
  Override present with named-human approval and anti-rubber-stamp clause.

Minor (non-blocking):
1. `MAX_SAFE_PAYLOAD_BYTES` is a module-private const in `contract.js:59` (not
   exported); TASK-001 must treat "conformant shape" as the 32 KiB literal or
   export the const — executor decision, either satisfies SPEC.
2. SPEC §4 `evaluateCompletionEvidence` signature lacks `modelJudgment` but
   TASK-003 test 4 and produced signature add it — additive same-param extension;
   freeze it in the executor report rather than editing SPEC.
3. `kind:'looser'` required by SPEC §4/FR06 has no dedicated test row in TASK-004
   (cases cover agree/stricter/unverifiable); executor should include a looser
   fixture to keep the enum honest — covered under existing "disagreement kinds
   typed" acceptance line.

