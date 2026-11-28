# Decision-Runtime Replay & Operator Reference

G7 (DR-10) explainable-trace surface for the decision-first-runtime. This doc
covers the three reader APIs, what the support bundle contains and excludes,
and the honest recovery/replay limits (SPEC §7) — including what is *not*
reconstructible.

All readers live under `src/core/agentRuntime/` and are pure: they perform no
writes, spawns, signals, or enqueues, and they read no config. Invocation is
gated by the `decisionRuntime.diagnostics` pinned flag (ships `default`;
absent/malformed → `off`, validated in `runtimeConfig.js`).

## 1. Rendering a timeline

```js
import { renderOperationTimeline } from '../src/core/agentRuntime/diagnostics.js';

const timeline = await renderOperationTimeline(storeDir, operationId);
// → frozen SanitizedTimeline
//   { version: 1, operationId, steps: Step[],
//     terminalState: string|null, journalTruncated: boolean, gaps: ReplayGap[] }
```

- `storeDir` is the runtime storage root (`.ukit/storage/agent-runtime/`);
  journals live under `storeDir/events/<operationId>.jsonl`.
- `steps[]` is the ordered journal walk: `{seq, eventType, observedAt,
  summary, artifactRefs[]}`. `summary` is assembled from the `eventType` plus a
  whitelist of enumerated code/state fields — raw `safePayload` text is never
  copied into output.
- `journalTruncated: true` means the journal tail was corrupt and discarded,
  exactly like the journal reader does.
- Missing journal → typed `DiagnosticsError` with `.code` of
  `journal_missing` | `malformed_event` | `unsupported_contract_version` |
  `replay_boundary`.
- Output is deterministic: two renders of the same journal are byte-identical.

## 2. Replaying an operation (logical replay only)

```js
import { replayOperation } from '../src/core/agentRuntime/diagnostics.js';

const result = await replayOperation(storeDir, operationId);
// → frozen ReplayResult
//   { version: 1, operationId, derivedState, lastSeq,
//     replayable: 'full'|'partial'|'none', gaps: ReplayGap[] }
```

Replay folds recorded SemanticEvents through `validateTransition` to derive
the logical state — it is a *reader*, never a re-executor. It MUST NOT spawn,
signal, write, or enqueue anything; the returned frozen object is the only
output. `gaps[]` records explicit non-replayable boundaries (§4 below).

## 3. Support bundle records

```js
import { buildRuntimeSupportRecords } from '../src/core/agentRuntime/runtimeSupport.js';

const bundle = await buildRuntimeSupportRecords(storeDir, { maxRecords, maxBytes });
// → { version: 'ukit-runtime-support/1', records[], coverage,
//     redaction_version }
```

Each operation becomes one bounded support record carrying counts, codes,
timings, and artifact digests ONLY.

**The bundle excludes (never emitted):**

- raw prompt text, raw command output, evidence payloads, secrets
- absolute host paths
- unsanitized `safePayload` strings — the only payload-derived values are
  state names, typed codes (`safePayload.code` / resolution / exit_code), and
  artifact sha256 digests
- raw operationIds — identifiers are pseudonymized per call (bundle-local
  salted sha256, `ref-<hex>` form); raw IDs appear only in the *local*
  timeline view, never in the shareable bundle

Every emitted record passes `sanitizeForSupport` (default-deny, second
privacy boundary). A record that fails the gate is **dropped and counted**
(`coverage.rejected_records`), never repaired and never bypassed.
`redaction_version` is stamped on output; material under an older version is
invalidated. Caps (`maxRecords` default 2000, `maxBytes` default 8 MiB) are
drop-and-count. Corrupt journals and unreadable dirs degrade to typed
coverage — they never throw raw and never fabricate records.

## 4. Recovery/replay limits — the honest boundary

**Can replay (logical, from journal):** derive `derivedState` by folding
recorded SemanticEvents through `validateTransition`; reconstruct the step
timeline incl. terminal state; list artifact refs/digests; identify
registered-vs-consumed continuations.

**Cannot replay / cannot reconstruct (explicit gaps → `partial`/`none`):**

- Non-idempotent side effects: the operation's OS-level effect (files
  written, network calls) is never re-executed and cannot be undone by
  replay. A `recovery_required` op stays unresolved by replay alone.
- `start_unconfirmed` / `orphan_possible` windows: spawn committed but
  outcome never recorded — replayable state is `unknown`, not inferred.
- External nondeterministic inputs (model responses, tool results not
  journaled): recorded outputs can be *displayed* (digests) but the
  decision cannot be re-derived — gap code `external_input`.
- Events lost in a corrupt journal tail: everything after last good seq.
- Cross-operation causality beyond recorded `artifactRefs`/continuation
  links — no fabricated causal chain.
- Host state at replay time ≠ host state at run time: PID/liveness facts
  are point-in-time observations, never re-checked as "still true".

## 5. Rollback

No storage format change; journals from G1 remain the input. Rollback = flag
`off` + files unreferenced; diagnostics are pure readers so removal is
deletion-safe, but convention stays flag-off. Support bundle output is
additive to the existing support dir; it never writes into
`.ukit/storage/agent-runtime/` journals.
