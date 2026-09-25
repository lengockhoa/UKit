# SPEC — C67 decision-first-runtime G5 (DR-07/08 adapters/context/quality)

## 1. Intent

Promote the queued G5 slice (`queued/decision-first-runtime/PLAN.md` §G5;
blueprints DR-07, DR-08; spec DR-FR10–12, FR14) to an executable cycle on top
of G1–G4 on main @ 77b58df4: **semantic output adapters + bounded context
bridge + deterministic completion evidence + shadow quality comparison**.
omp host surface only per `inventory/g0-verdict.md`. Default `off` behind
pinned `decisionRuntime.*` stage keys.

Deliverables in scope:

1. `adapters.js` — generic shell parser + **one** selected tool parser.
   Selection by measured usage (DR-FR10): UKit's own workloads run
   `vitest`/`yarn test` (inventory baseline fixtures all vitest invocations),
   so the selected parser is **Vitest**. Git output is parsed by the generic
   profile; Pytest/npm/etc. explicitly deferred (queued §14: parser choice is
   usage-baseline, not Pytest-by-default).
2. `context.js` — `compileRuntimeContext`: bounded context packet from goal /
   current verified state / constraints / evidence / pending ops within a hard
   byte budget, reusing `src/index/resolveContext.js` and memory
   `eligible()`/read policy (`src/core/memory/policy.js`); every included item
   carries source/age labels and omitted items are visible.
3. `completionGate.js` — `evaluateCompletionEvidence`: bridges G4 VM terminal
   state to `src/index/verificationPlan.js` requirements and the installed
   `execution-ledger.mjs` evidence surface **read-only** — no edits to ledger,
   no second Stop coordinator. Deterministic failed checks or unmet
   requirements block `PASS` regardless of any model judgment.
4. `qualityComparison.js` — shadow comparison harness: runs the semantic
   adapter + completion evidence path alongside the existing ledger verdict
   on recorded/synthetic fixtures only, measures disagreement (never spawns
   duplicate side-effecting commands; queued SPEC §13).

## 2. Functional requirements

- **G5-FR01** `adaptOutput(stream, toolProfile)` — async-iterable or
  buffer-input adapter emitting contract-valid `SemanticEvent`s
  (`validateSemanticEvent` from `src/core/agentRuntime/contract.js`):
  `eventType: 'tool.output.summary'`, bounded `safePayload`
  (status/counts/summary ≤ `MAX_SAFE_PAYLOAD_BYTES`), `artifactRefs` pointing
  at bounded stored artifacts for anything larger. Never emits an unvalidated
  PASS: a parse that cannot establish pass/fail emits
  `status: 'indeterminate'`, never `passed`.
- **G5-FR02** Two profiles: `generic` (exit code + byte count + bounded tail
  digest, works for any tool) and `vitest` (test files/tests passed/failed
  counts, failed names bounded, duration). Unknown/malformed output falls
  back to `generic`; the vitest parser failing degrades to generic + a
  `parseFallback` marker, never fabricates counts.
- **G5-FR03** Raw output is never sent wholesale to model, event store, or
  logs: `safePayload` ≤ 32 KiB cap enforced; oversize content → artifact ref
  via existing `artifacts.js` owner; secret-shaped lines redacted via the
  existing sensitive-value policy where available, else dropped (tested via
  fixture with an obvious `SECRET=...` line — assert absent).
- **G5-FR04** `compileRuntimeContext(task, evidence, budget)` → frozen
  `BoundedContext { packet, included: [{source, ref, bytes, age?}], omitted:
  [{source, ref, reason}] }`. `packet` byte length ≤ `budget` including
  framing/metadata labels; stale evidence marked or omitted; no
  policy-ineligible memory record is ever included (eligible() gate, same
  read path as memory W1); unverified memory is labeled `unverified`, never
  injected as instruction.
- **G5-FR05** `evaluateCompletionEvidence(requirements, checks,
  operationRefs)` → frozen `CompletionVerdict`: `{ verdict:
  'PASS'|'MORE_EVIDENCE'|'FIX_REQUIRED'|'FAILED', satisfied: [reqId],
  missing: [reqId], failedChecks: [{checkId, evidenceRef}],
  unprovenRequirements: [reqId], patchId? }`. Any failed check or unmet
  requirement → not `PASS`, full stop; model-review layer may only ask for
  more evidence, never convert FAIL→PASS.
- **G5-FR06** `runQualityShadow(fixtures, { config })` → deterministic report:
  per fixture, compare `evaluateCompletionEvidence` output vs. the recorded
  ledger `evaluateCompletion` result; count agreements, disagreements (typed
  `false_pass_block` = ledger released where evidence fails — measured, not
  judged), and `unverifiable` rows. Pure replay: no ledger writes, no VM
  spawns, no model calls.
- **G5-FR07** Flags: `decisionRuntime.adapters`, `decisionRuntime.context`,
  `decisionRuntime.completion`, `decisionRuntime.quality` — pinned stage keys
  beside `contract|supervisor|scheduler|vm`, `off` default, malformed → `off`.
  `off` → zero behavior change, zero `.ukit/storage/agent-runtime/` writes
  beyond existing G1–G4 layout.

## 3. Non-goals

- No G6 optimization/canary/optimization gate work; no G7 delivery/release.
- No new canonical memory, no FTS/vector index, no durable memory engine —
  reads reuse existing `eligible()` policy only.
- No edits to `execution-ledger.mjs` semantics or the Stop coordinator;
  completion gate consumes it read-only.
- No SQLite, no schema `06`, no real command execution inside the quality
  harness (recorded fixtures only).
- No Pytest/npm/Ruff/Mypy profiles, no Git-specialized parsing.
- No template_project shipped-mirror changes unless a touched runtime file's
  source↔mirror parity contract requires it — G5 modules are `src/`-only
  prototypes behind `off`; ledger integration is read-only so no mirror
  change is expected.
- omp-scoped: no Claude/Codex host interception probing this cycle.

## 4. Interfaces (frozen for wave parallelism)

```js
// adapters.js
export const TOOL_PROFILES = Object.freeze(['generic', 'vitest']);
export function adaptOutput({ stream | chunks, toolProfile, operationId,
  now?, artifactStore? }) → Promise<{ events: SemanticEvent[],
  artifactRefs: string[], parseStatus: 'parsed'|'generic'|'parse_fallback' }>

// context.js
export function compileRuntimeContext({ task, verifiedState, evidence,
  memoryRecords?, budget, now? }) → { ok:true, context: BoundedContext }
  | { ok:false, code:'over_budget'|'malformed_input' }

// completionGate.js
export function evaluateCompletionEvidence({ requirements, checks,
  operationRefs, vmStatus?, modelJudgment?, now? }) → CompletionVerdict

// qualityComparison.js
export function runQualityShadow({ fixtures }) → { rows: [
  { id, gate: 'PASS'|'MORE_EVIDENCE'|'FIX_REQUIRED'|'FAILED'|'unverifiable',
    ledger: { complete:boolean, continue:boolean }, agreement:boolean,
    kind: 'agree'|'stricter'|'looser'|'unverifiable' } ], summary:
  { total, agreements, disagreements, falsePassBlocks, unverifiable } }
```

`CompletionVerdict` precedence: `FAILED` (any failed check) >
`FIX_REQUIRED` (failed verification or stale evidence requiring rework) >
`MORE_EVIDENCE` (requirement unproven, exit clean) > `PASS`.

## 5. Test matrix (per-task edges)

- adapters: success/failure vitest output → exact counts + artifact ref;
  malformed/unknown output → generic fallback; oversize (synthetic large
  stream, not 1GB — cap-enforced chunking) → bounded payload + artifact, no
  raw text in any emitted event; secret-shaped line absent from safePayload.
- context: complete packet under budget; over-budget → hard cap honored,
  omissions listed with reason; policy-ineligible memory excluded;
  unverified record labeled not instructed.
- completionGate: all requirements satisfied + fresh checks → PASS;
  exit-0-but-unproven requirement → MORE_EVIDENCE; failed check or stale
  evidence + any positive model judgment → FIX_REQUIRED/FAILED (no override).
- quality: fixtures with agreed PASS, agreed block, ledger-release-where-
  evidence-fails (false-pass measured), unverifiable row — counts exact.

## 6. Verification evidence rule

`PASS` requires exercised verification in this turn: targeted vitest file +
full `yarn test` at wave boundary. No task reports PASS on inspection alone;
`yarn test` failure blocks the wave, not just the task — that is the G5
completion rule applied to the cycle itself.
