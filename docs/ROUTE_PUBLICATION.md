# Route publication contract

Scope: how a session's route state is published (`skill-router.sh`, `route-task.mjs`) and how readers decide
whether what they read is a committed route. Source wins over this doc. Tests: `tests/hooks/routePublicationMatrix.test.js`,
`tests/index/routeTaskAtomicWrites.test.js`, `tests/hooks/handoffProvenance.test.js`.

## Files

| File | Role |
|---|---|
| `.claude/ukit/skill-router-state.json` | **Shared slot.** One document for the whole project; whichever session wrote last owns it. |
| `.ukit/storage/cache/route-state/<session>.json` | **Per-session sidecar.** Pending marker, then commit record. |
| `.ukit/storage/runs/handoff-provenance/*.authority` | **Ownership authority.** Unrelated to publication (see below). |

`routePersistenceRevision` is a fresh UUID per publication. It is a persistence revision (ABA guard), not an ownership generation.

## Protocol (writer holds the sidecar lock for all three steps; lock order authority → sidecar → shared)

1. **Pending marker** — atomic rename of `{sessionId, taskInstanceId, routeGeneration, routePersistenceRevision, routePublicationIncomplete:true}` into the sidecar.
2. **Shared write** — atomic rename of the full document (carrying the same revision) into the shared slot.
3. **Commit point** — atomic rename of the full document, without the incomplete flag, into the sidecar.

**A publication is committed iff the sidecar has no `routePublicationIncomplete` and its `routePersistenceRevision` equals the shared document's.** Nothing earlier is a commit; the success return is only produced after step 3.

Failure handling inside the writer:

- Fails before step 1: nothing changed.
- Shared write fails or the shared lock is busy: if the shared slot is byte-identical to what the writer read before step 1, the previous sidecar bytes are restored exactly (other writers compare exact bytes); if the slot changed (another session took it) the marker **stays**. A failed rollback also leaves the marker.
- Step 3 fails: the marker stays; the call reports failure (the CLI throws, the hook errors). It never reports committed.
- Crash at any point: whatever was renamed stays on disk. Crash after step 3 = committed.

## How readers recognise the state

For session `S`, with shared document `D` and sidecar `C`:

| Observation | Meaning | Reader decision |
|---|---|---|
| `C.routePublicationIncomplete` (any `D`) | write in flight or crashed | **incomplete** (fail closed) |
| `D.routePersistenceRevision` set, `C` missing/corrupt/other revision | uncommitted or torn | **incomplete** |
| `D.sessionId === S`, revisions equal, `C` complete | committed | use `D` |
| `D` has no revision and `C` has no pending flag | legacy snapshot (pre-protocol) | use as before; no metadata to check |
| `D.sessionId !== S` | shared slot belongs to another session | never adopt `D`; use `C` only if it is complete; a pending `C` stays incomplete |

An incomplete route is `{sessionId, routePublicationIncomplete:true}` — no task id, no `routeSummary`, so it cannot be mistaken for an ordinary task.
Stop blocks with "route publication incomplete … completion is unproven"; it never allows and never releases an old task.
Corrupt/missing metadata is never repaired by a reader. The next committed writer supersedes it.

## Recovery

- **Next ordinary writer**: a pending/unconfirmed previous route is not a continuation source (`publishedPrevious` in the hook, equivalent filter in `route-task.mjs`). The writer mints a fresh task and publishes a new committed revision. The old task id is not resurrected, and a stale writer cannot overwrite a newer publication (expected-bytes compare under the sidecar lock).
- **Shared slot replaced by another session**: our marker stays; our session reads incomplete until it publishes again. We never adopt the other session's document.
- **Lock failure**: `withAsyncLock` returns `busy`/`aborted`; the writer does not run unlocked and does not report success.
- **Explicit handoff recovery** (`--recover-run=… --generation=N`) goes through the same sidecar lock and writes through the same protocol; it does not change owner or generation.
- Whole-storage rollback (sidecar and shared both restored to an older, mutually consistent pair) is undetectable inside one failure domain. The protocol does not claim to detect it and uses no synthetic markers.

## Relation to ownership

Ownership is decided only by the authority record (`handoff-provenance.mjs`: `OWNED` / `NOT_OWNED` / `UNKNOWN`). Publication metadata **never grants ownership**:
`resolveCursorApplicability` returns `UNKNOWN` for a pending, foreign or identity-less route. A committed route is necessary context, never sufficient proof.
Order for an explicit claim: route prepared in memory → authority commit (sole ownership commit point) → route publication. A denied claim mutates no route, shared state, authority, claim or cursor.
Failure after the authority commit reports `committed-but-unreconciled` with the exact `--recover-run` command.

### Legacy runs (live cursor without a `RunId`) — explicit adoption

A cursor written before the ownership authority existed has no `RunId:` and therefore no binding. It is never adopted at session start, at Stop, or by the model-driven Skill path. Only the owner's explicit `/ukit:handoff-fullstack --adopt-legacy-run=<id>` (the id is `handoff-<sha256 of the exact cursor bytes>`, printed by a bare invocation) adopts it:

- Under the authority lock: the cursor bytes must still hash to `<id>`, have no `RunId`, not be `Phase: done`, and carry a `Command:` line; otherwise nothing is written.
- The identity is created by the same `bindWhileLocked` used by `bindHandoffRun` (no second authority); then a `RunId:` line is stamped after `Command:`. Phase, `Next:`, `ExitPredicate` and evidence are untouched — adoption never marks a run done and never repairs a malformed predicate.
- Existing authority/binding for the id: refused unless the recorded owner is the invoking session (crash between the authority commit and the stamp), in which case the run is claimed for the new task and the stamp completes. Corrupt state and other owners are refused unchanged; concurrent adopters serialize on the lock (one winner).
- Route publication after the commit follows the same `committed-but-unreconciled` / `--recover-run` rule.

## Reader / writer inventory

| Component | Kind | Status |
|---|---|---|
| `execution-ledger.mjs` `readRouteState` / `readSessionRouteState` | Stop-side reader | compliant; matrix + `routeTaskAtomicWrites` |
| `stop-coordinator.mjs` advisory writers (`updateCommittedRouteState`) | advisory writer | compliant: annotate only the committed publication read, under the sidecar lock, else skip; never rewrite a stale snapshot |
| `handoff-provenance.mjs` `resolveCursorApplicability` | ownership reader | compliant (`UNKNOWN` on pending) |
| `loop-state.mjs` `coherentRoutingContext`, `block-breaker.mjs` | readers | compliant |
| `delegation-gate.mjs` | reader | compliant |
| `reinject-context.mjs` `loadFreshRouteState` | advisory reader | compliant (this change); matrix test |
| `compact-threshold.mjs` prompt mode | advisory reader | compliant (this change); no dedicated test |
| `verification-guard.sh` | advisory reader | compliant (this change); no dedicated test |
| `skill-router.sh` `persistRouteState*` | production writer | compliant; matrix |
| `route-task.mjs` `persistSharedRouteState` | production writer | compliant; matrix |
| `skill-router.sh` / `route-task.mjs` previous-state read | writer input | compliant (this change): pending/unconfirmed → not a previous route |
