# SPEC — C69 decision-first-runtime G7 (DR-10 replay/operational delivery, final)

> 2026-09-25. Canonical spec for cycle C69. Implements queued
> `decision-first-runtime/PLAN.md` §3 gate G7 (line 33) + `tasks/DR-10.md` on
> top of the G1–G6 runtime landed on main @ `f0d52fad` (package 3.0.8).
> omp-scoped per `inventory/g0-verdict.md`. MUST applies only to this slice;
> every new surface stays `off` by default and is reversible by flags, never
> by deletion.

## 1. Problem and evidence

G1–G6 shipped the full opt-in decision-first runtime
(`src/core/agentRuntime/`: contract, eventStore, supervisor, recovery,
artifacts, liveness, planCompiler, vmEngine, adapters, context,
completionGate, qualityComparison, promotion, resourcePolicy, evaluation)
plus the decision plane (`src/decision/runtime*`) behind 9 pinned
`decisionRuntime.*` stage keys, all `off` (`src/core/runtimeConfig.js:451-472`).
What is missing is the G7 gate (queued PLAN §3 line 33): "explainable
traces/support, install/update/release; recovery/replay limits stated;
privacy-sanitized bundle". An operator cannot currently:

1. See *why* an operation ended up in `recovery_required` — the journal is
   machine truth (`events/<operationId>.jsonl`) with no human-readable,
   evidence-linked explanation.
2. Export a sanitized diagnostic bundle about runtime operations — the DF
   support projector (`src/core/observability/support/projector.js`) covers
   DF telemetry records only; no runtime-operation records flow through its
   privacy gate.
3. Read an honest statement of what replay/recovery can and cannot
   reconstruct — recovery codes exist (`recovery.js:19-26`) but the limits
   are code comments, not operator docs.
4. Prove the shipped install/update/release path still carries every G1–G7
   file — manifest/pack parity has never been re-verified since the runtime
   modules landed.

## 2. Goals

- G7-FR01 `renderOperationTimeline(dir, operationId, opts?)`
  → `Promise<SanitizedTimeline>` — new module
  `src/core/agentRuntime/diagnostics.js`; reads the operation journal via
  `readJournal` (eventStore.js:179) and emits a deterministic, frozen,
  human-readable timeline: ordered steps `{seq, eventType, observedAt,
  summary, artifactRefs[]}` where `summary` is derived from
  `safePayload` + event metadata only — never raw output. Truncated/corrupt
  journal tail handled exactly like the journal reader (discard tail,
  `journalTruncated: true` flag on the result). Missing journal → typed
  `DiagnosticsError('journal_missing')`.
- G7-FR02 `replayOperation(dir, operationId, opts?)` →
  `Promise<ReplayResult>` — read-only logical replay: derives state by
  walking the journal through `validateTransition` (contract.js:78). It
  MUST NOT spawn, signal, write, or enqueue anything; the only permitted
  output artifact is the returned frozen object. Result carries
  `{derivedState, lastSeq, replayable: 'full'|'partial'|'none', gaps[]}`
  where `gaps[]` records explicit non-replayable boundaries (see §7).
- G7-FR03 `buildRuntimeSupportRecords(dir, opts?)` →
  `Promise<records[]>` — derives bounded runtime-operation records
  (per-operation: operationId pseudonymizable, terminal state, event count,
  error/recovery codes, durationMs, artifact digests — counts/codes/hashes
  only) and passes each through `sanitizeForSupport`
  (observability/privacy/sanitizeForSupport.js). Any record failing the
  gate is dropped with a coverage counter, never repaired or passed
  through. Raw prompt/evidence/secret-shaped content can never appear —
  `safePayload` strings are not copied into records.
- G7-FR04 Operator documentation — `docs/decision-runtime-replay.md`
  (new, bounded): how to render a timeline, what the support bundle
  contains and excludes, and the honest recovery/replay limits in §7 —
  including what is *not* reconstructible.
- G7-FR05 Install/update path verification — run the manifest/pack
  parity checks (`yarn test:artifact`, `npm pack --dry-run --json`) and
  confirm every `src/core/agentRuntime/*.js` file and this slice's new
  files are inside the npm tarball; record evidence in
  `inventory/g7-install-verify.md`. No code change expected; a missing
  file is a packaging bug to fix in-place.
- G7-FR06 Release readiness — evidence-only, C62 convention
  (`inventory/c62-release-readiness.md`): `node
  scripts/release/verify-release.mjs`, `yarn docs:render:check`,
  `npm pack --dry-run --json`, `tests/core/packageVersion.test.js`.
  **Default: prepare-only — no version bump, no publish.** A bump/publish
  is permitted only if the owner approval chain explicitly authorizes it
  inside this cycle; otherwise the report ends `not shipped — still
  missing push/release/npm`. npm parity (`npm view @ngockhoale/ukit
  version` = package.json = git tag) is required **only if** a bump ships.
- G7-FR07 Flag gating — one new pinned key `decisionRuntime.diagnostics`
  (stage `off` default) added in the existing per-key validation loop
  (`runtimeConfig.js:777-790`); absent/malformed → `off`. Diagnostics is
  read-only so `off` only gates *invocation* by future callers — the pure
  module itself performs no config reads (same convention as
  eventStore.js).

## 3. Non-goals

None — G7 is the final gate of the decision-first-runtime roadmap. All
remaining roadmap scope is inside this slice. (Still excluded by the
standing runtime invariants, not by scope choice: no host-loop takeover,
no daemon, no SQLite, no side-effect replay, no fabricated cost numbers,
no multi-host claims — omp/darwin-arm64 is the tested surface.)

## 4. Shapes (target, frozen before tasks go `ready`)

```text
SanitizedTimeline = { version: 1, operationId, steps: Step[],
  terminalState: string|null, journalTruncated: boolean,
  gaps: ReplayGap[] }                                        // frozen
Step = { seq: number, eventType: string, observedAt: string,
  summary: string, artifactRefs: string[] }                  // frozen
ReplayResult = { version: 1, operationId, derivedState: string,
  lastSeq: number, replayable: 'full'|'partial'|'none',
  gaps: ReplayGap[] }                                        // frozen
ReplayGap = { seq: number, code: string, detail: string }    // frozen
RuntimeSupportRecord = canonical record shape accepted by
  sanitizeForSupport — counts/codes/timings/digests only
DiagnosticsError = Error with .code: 'journal_missing' |
  'malformed_event' | 'unsupported_contract_version' |
  'replay_boundary'
```

## 5. Privacy contract (signed BEFORE implementation)

- Records and timelines carry **codes, counts, timings, artifact digests**
  only. Never raw prompt text, raw command output, evidence payloads,
  secrets, absolute host paths, or unsanitized `safePayload` strings —
  `summary` strings are assembled from eventType + enumerated code fields,
  not copied from payload text.
- Every emitted support record MUST pass `sanitizeForSupport`; a record
  that fails is dropped and counted (`coverage.rejected_records`
  convention from projector.js:290-293). No repair path.
- Identifiers in bundle material are pseudonymized per projection
  (bundle-local salted sha256, projector.js:32-34 convention) — raw
  operationIds appear in the *local* timeline view but never in the
  shareable bundle.
- `redaction_version` stamped on bundle output; material under an older
  version is invalidated (projector convention).

## 6. Acceptance

- All unit tests green (≥1 happy + ≥2 distinct edges per task); `yarn
  test` clean at wave boundary.
- `replayOperation` proven read-only: zero writes under the runtime
  storage dir during replay (assert via mtime/dir-hash fixture), zero
  spawn calls.
- Timeline deterministic: two renders of the same journal byte-identical.
- Privacy: a journal fixture containing secret-shaped/oversize content in
  `safePayload` yields zero leak — record dropped + counted, or summary
  contains only codes; no raw string copied.
- `docs/decision-runtime-replay.md` states every §7 limit including
  "cannot reconstruct" items.
- `inventory/g7-install-verify.md` + `inventory/g7-release-readiness.md`
  committed with real command output; verdict honest (`not shipped`
  unless approval chain authorized).
- Independent reviewer re-runs Verification Commands fresh.

## 7. Recovery/replay limits (the honest boundary the docs must state)

**Can replay (logical, from journal):** derive `derivedState` by folding
recorded SemanticEvents through `validateTransition`; reconstruct the
step timeline incl. terminal state; list artifact refs/digests; identify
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

## 8. Ownership and components

New files owned by this slice: `src/core/agentRuntime/diagnostics.js`,
`src/core/agentRuntime/runtimeSupport.js`,
`tests/core/agentRuntime/diagnostics.test.js`,
`tests/core/agentRuntime/runtimeSupport.test.js`,
`docs/decision-runtime-replay.md`, `inventory/g7-*.md`.
Existing files touched: `src/core/runtimeConfig.js` (one pinned key),
`CHANGELOG.md` (draft entry only if release prep warrants).
Reuse, do not fork: `readJournal`/`deriveOperationState` (eventStore),
`validateTransition`/`isTerminal` (contract), `sanitizeForSupport` +
`REDACTION_VERSION` (observability/privacy), bundle pseudonymization
convention (support/projector).

## 9. Migration / deployment / rollback

No storage format change; journals from G1 remain the input. Rollback =
flag `off` + files unreferenced; diagnostics are pure readers so removal
is deletion-safe, but convention stays flag-off. Support bundle output is
additive to the existing support dir; it never writes into
`.ukit/storage/agent-runtime/` journals.

## 10. Review checklist

Replay never side-effects; sanitization is default-deny through the
existing gate, not a new ad-hoc filter; limits doc lists the *cannot*
items verbatim from §7; install-verify covers all 15 agentRuntime modules
+ 2 new; release readiness defaults to prepare-only; no stage promotion;
no fabricated cost/token numbers (`UNKNOWN`).
