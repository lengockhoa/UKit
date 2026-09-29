# C92 audit — group E (agent runtime / supervisor lane)

Scope: `src/core/agentRuntime/` — supervisor.js, liveness.js, recovery.js,
resourcePolicy.js, completionGate.js, shadowRun.js, promotion.js, vmEngine.js,
telemetry.js, artifacts.js, planCompiler.js, planLibrary.js, contract.js,
context.js, evaluation.js, diagnostics.js, adapters.js, qualityComparison.js,
runtimeSupport.js. All read. Read-only audit — no source/test/config file was
modified; harnesses live in `/tmp/c92e/`.

Deduped against `REPORT-C90-bug-sweep.md`, `REPORT-C91-bug-sweep-addendum.md`,
`tasks/TASK-C91-010.md`, `tasks/TASK-C91-026.md`.

Twin structure: no `.claude/**` or `template_project/.claude/**` twin of
`src/core/agentRuntime/` exists (`find` for `*supervisor*` / `*agentRuntime*` /
`*vmEngine*` under both trees returns nothing) — the installed runtime ships the
`.claude/ukit/index/*.mjs` helpers only. No divergence findings are possible in
this group.

---

### C92-E-01 — `killGroup` signals the ukit CLI's own process group when `op.pgid` is still null

- Severity: critical
- Location: `src/core/agentRuntime/supervisor.js:344` (guard at :337-342, field init at :578, assignment at :644, default impl at :79)
- Trigger: any cancel/timeout/close that reaches `killGroup(op, sig)` before
  `op.pgid = proc.pid` has run — i.e. while the op is in the pre-spawn window
  (`queued`/`starting`), or after a spawn failure left the op non-terminal
  (see C92-E-02, which makes this deterministic). Reached in production via
  `supervisor.cancel()` → `performCancel()` and via `supervisor.close()`
  (shadowRun.js:697 calls `supervisor.close()` in `runLivePlan`'s `finally`).
- Execution trace: `cancel(opId)` (:707) → `performCancel(op, reason)` →
  `killGroup(op, SIGTERM)` (:344) → `op.pgid` is `null` (:578, never assigned
  because `spawnImpl` has not returned yet) → `-op.pgid` evaluates to `-0`,
  which Node coerces to `0` → `killImpl(signal, 0)` → default
  `defaultKillImpl = (signal, target) => process.kill(target, signal)` (:79) →
  `process.kill(0, 'SIGTERM')` → POSIX `kill(0, sig)` signals **every process in
  the caller's own process group**, i.e. the ukit CLI process and every sibling
  it shares a group with. The `catch` at :345 swallows nothing here — the call
  succeeds.
- Root cause: `killGroup` negates `op.pgid` without checking that a pgid was
  ever assigned, and `-null` is a valid `process.kill` target (`0`) rather than
  an error.
- Evidence:

  ```js
  // supervisor.js:337-348
  function killGroup(op, signal) {
    // Revalidate ownership: if we believe the child already exited, do not
    // signal a possibly-recycled pgid we no longer own.
    if (op.exited || signal === 0) {
      return;
    }
    try {
      killImpl(signal, -op.pgid);        // <-- :344, op.pgid may be null
    } catch {
      // ESRCH: group already gone — nothing owned left to reap.
    }
  }
  ```

  ```js
  // supervisor.js:578   pgid: null,
  // supervisor.js:644   op.pgid = proc.pid;   // only ever set here
  // supervisor.js:79    const defaultKillImpl = (signal, target) => process.kill(target, signal);
  ```

  Note the contrast at :332, where the same file *does* handle the null case:
  `const pid = op.proc?.pid ?? op.pgid;`

  Harness `/tmp/c92e/h1.mjs` — `cancel()` issued during the pre-spawn
  `await transition(op,'starting')` window, with an injected `killImpl` that
  records its arguments:

  ```
  cancel() -> {"ok":true}
  killCalls after cancel: [{"signal":"SIGTERM","target":0,"targetIsZero":true,"typeofTarget":"number"}]
  spawned count: 1
  --- what -op.pgid evaluates to when pgid=null: -0 Object.is(-null,-0): true
  ```

  Harness `/tmp/c92e/h2.mjs` + `child.mjs` — proof that target `0` is actually
  *delivered* (run inside a `detached: true` child so the signal could not reach
  the audit shell):

  ```
  [out] CHILD pid= 32043 pgid own group; grandchild pid= 32052
  [out] CHILD: received SIGTERM from process.kill(-0)
  child exit code= 0 signal= null
  ```

  Harness `/tmp/c92e/h5.mjs` established that only the `null` case is lethal:
  `process.kill(-null, sig)` → accepted as target `0`; `process.kill(-undefined, sig)`
  → `NaN` → throws `ERR_INVALID_ARG_TYPE` (caught at :345).
- Impact: a cancel or a `supervisor.close()` during the pre-spawn window sends
  SIGTERM (and SIGKILL, from `close()` at :763) to the ukit CLI's entire process
  group — the CLI itself, and on a typical interactive invocation the shell
  pipeline it belongs to. The owned child that was meant to be killed is not
  signalled at all (it does not exist yet), so the actual cancel is a no-op while
  an unrelated set of processes dies. This is the opposite of the module's stated
  ownership invariant ("owned children only; no engine's own process lifecycle is
  hijacked", adapters.js:351-356).
- Confidence: CONFIRMED

---

### C92-E-02 — `starting → failed` is not a legal contract edge, so a spawn failure strands the operation non-terminal forever

- Severity: high
- Location: `src/core/agentRuntime/contract.js` `TRANSITIONS.starting`; consumed at `src/core/agentRuntime/supervisor.js:624` and `:304-320`
- Trigger: `spawnImpl` throws synchronously inside `start()`. Real production
  causes (all verified by spawning for real in `/tmp/c92e/h6.mjs`): a NUL byte in
  any `spec.argv` element (`ERR_INVALID_ARG_VALUE args[1]`), a NUL in
  `spec.command`, a NUL in any `spec.env` value (`ERR_INVALID_ARG_VALUE
  options.env['BAD']`), or a non-string `spec.cwd`. `shadowRun.js`'s
  `liveLaunchSpec` forwards `spec.command`, `spec.argv` and `spec.env` from the
  plan artifact without validating them, so plan-supplied data reaches
  `spawnImpl` unchecked.
- Execution trace: `start(spec)` → `spawnImpl(...)` throws (:623) →
  `await transition(op, 'failed', {error:{code:'spawn_failed',…}})` (:624) →
  `transition()` calls `validateTransition('starting','failed',…)` (:306) →
  the legal-edge table has no `starting → failed` entry → verdict
  `{ok:false, code:'invalid_transition'}` → `transition` **returns the verdict
  and returns early at :307**, so `op.state` is never updated, no journal event
  is appended, and no state file is written → `start()` returns
  `{ok:false, code:'spawn_failed'}` (:640) but leaves the op in `operations`
  with `state:'starting'`, `exited:false` → the next `supervisor.close()` sees
  `!op.exited && !isTerminal(op.state)` (:761) and calls
  `killGroup(op, SIGKILL)` with `op.pgid` still `null` → C92-E-01 fires
  deterministically.
- Root cause: the frozen transition table omits the `starting → failed` edge
  (and `starting → cancelled`), so the only failure path out of `starting` is
  silently rejected by the very validator the supervisor routes it through.
- Evidence:

  ```js
  // contract.js — TRANSITIONS
  queued:            new Set(['starting', 'recovery_required']),
  starting:          new Set(['running', 'cancel_pending', 'recovery_required']),
  running:           new Set(['completed', 'failed', 'cancel_pending', 'retry_pending', 'recovery_required']),
  ```

  ```js
  // supervisor.js:304-308
  function transition(op, to, extra = {}, artifactRefs) {
    const from = op.state;
    const verdict = validateTransition(from, to, { fencingEpoch, ownerEpoch });
    if (!verdict.ok) return Promise.resolve(verdict);   // silent: no journal, no state write
  ```

  Harness `/tmp/c92e/h3.mjs` (real supervisor, real journal dir, `spawnImpl`
  throwing as Node itself does for a NUL-bearing argv):

  ```
  validateTransition(starting -> failed): {"ok":false,"code":"invalid_transition"}
  validateTransition(starting -> running): {"ok":true}
  start() -> {"ok":false,"code":"spawn_failed"}
  journal events: [{"seq":1,"type":"operation.transition","payload":{"from":"queued","to":"starting","attempt":1,"sideEffectClass":"write"}}]
  state file: {"operationId":"op-spawnfail","state":"starting","fencingEpoch":1,"contractVersion":1}
  killCalls from close(): [{"signal":"SIGKILL","target":0}]
  ```
- Impact: three losses. (1) The failure is never recorded — the journal's last
  word on the operation is `starting`, so replay/diagnostics classify it as an
  unresolved start window rather than a failed spawn, and `recovery.js` will
  later call it `orphan_possible`/`exited_unconfirmed` for a child that never
  existed. (2) The op is never removed from the live set and never reaches a
  terminal state, so `close()` treats it as a live child. (3) That `close()`
  path is the deterministic trigger for C92-E-01's `process.kill(0, SIGKILL)`.
  Distinct from TASK-C91-010, which covers the *journal-append-failure* gate
  before spawn (C90-08); this is the contract edge on the *spawn-throw*
  recovery path and is unaffected by that fix.
- Confidence: CONFIRMED

---

### C92-E-03 — the supervisor never persists pid/processStartTime, so restart reconciliation cannot see a live owned child and declares it exited

- Severity: high
- Location: `src/core/agentRuntime/supervisor.js:313-317`, `:371-375`, `:487` (writers) vs `src/core/agentRuntime/recovery.js:219-226`, `:234-248`, `:251-258`, `:262-265` (readers)
- Trigger: the owner process dies (crash, SIGKILL, `kill -9` on the CLI) while
  an operation is `running`. Its child was spawned `detached` into its own
  process group, so it survives. A later owner calls
  `supervisor.reconcile()` (:716) → `reconcileOwnedOperations`.
- Execution trace: `transition(op,'running')` → `writeOperationState(runtimeDir,
  op.id, {state, fencingEpoch, ownerEpoch})` (:313-317) →
  `eventStore.writeOperationState` writes exactly `{operationId, ...state,
  contractVersion}` and adds nothing (eventStore.js:384-389), and it
  *overwrites* the file wholesale each time → the on-disk state record has no
  `pid`, no `processStartTime`, no `spawned`, no `exitStatus` → owner dies →
  new owner `reconcile()` → `recovery.js` reads the record, `pid` is `undefined`
  → the liveness fence at :234-248 cannot run, the crash-window branch at
  :219-226 (`stateRec?.spawned === true || Number.isInteger(stateRec?.pid)`) is
  false → falls through to the tail at :262-265, where `effectiveState` is
  `running` (not `starting`) so `tailCode` is `exited_unconfirmed` → the
  still-running child is reported as gone.
- Root cause: every `writeOperationState` call site passes only
  `{state, fencingEpoch, ownerEpoch}`, so the launch metadata `recovery.js` is
  built to fence on is never written to the state cache at all.
- Evidence:

  ```js
  // supervisor.js:313-317 — the only shape ever persisted (same at :371-375, :487)
  await writeOperationState(runtimeDir, op.id, {
    state: to,
    fencingEpoch,
    ownerEpoch,
  });
  ```

  ```js
  // eventStore.js:384-389 — pure pass-through, adds nothing, full overwrite
  export async function writeOperationState(dir, operationId, state, opts = {}) {
    await opts.hooks?.beforeWrite?.();
    const file = statePath(dir, operationId);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await writeFileAtomic(file, `${JSON.stringify({ operationId, ...state, contractVersion: CONTRACT_VERSION })}\n`);
  }
  ```

  Harness `/tmp/c92e/h7.mjs` — real supervisor, real `sleep 60` child, then
  `reconcileOwnedOperations` run as a fresh owner with a process table that
  *does* prove the pid alive:

  ```
  start -> {"operationId":"op-live","pid":4130,"state":"running"}
  PERSISTED STATE FILE: {"operationId":"op-live","state":"running","fencingEpoch":1,"contractVersion":1}
  has pid field? false
  reconcile -> [{"operationId":"op-live","resolution":"recovery_required","code":"exited_unconfirmed"}]
  child pid 4130 still alive after reconcile: true
  ```
- Impact: the documented restart invariants are unenforceable in production.
  `recovery.js`'s `resumed`/`alive_owned` and `live_mismatch` branches and its
  `exitStatus` terminal backfill are dead code — no execution path can ever
  reach them, because the fields they key on are never written. Concretely: a
  detached child that is still running and still writing to its artifacts is
  reported as `exited_unconfirmed`, so the new owner both (a) asserts a process
  is gone while it is alive and mutating the workspace, and (b) has no pid with
  which to reap it — the child is orphaned for the rest of its natural life.
  The `processStartTime` half of the ownership fence ("never kill a PID not
  provably ours") also has no input, so any future fix that reads `pid` from
  this record has nothing to fence against.
- Confidence: CONFIRMED

---

## Dropped

Candidates examined and rejected, with the reason each one is not a reportable bug.

- **`adaptOutput` / `ingestResultEnvelope` (adapters.js), `compileRuntimeContext` /
  `buildSubagentContext` (context.js), `probeSubagentCapabilities` (adapters.js)** —
  no production caller. `grep` across `src/` and `bin/` finds callers only in
  `tests/`. Everything found inside them (unbounded `collectInput` buffering of a
  child stream with no byte cap unlike artifacts.js; `safePayload` going stale at
  adapters.js:341 after the `!v.ok` rewrite at :327 so `endToolSpan` closes on the
  pre-rewrite status; `items.find` lineage merge in context.js:423 matching a
  contract item when a candidate reuses a `contract:*` ref) is therefore not
  reachable in an actual execution path.
- **vmEngine `resume()` marks never-started RUN nodes as `running` without
  spawning them** (`vmEngine.js:852-854` activates a still-`queued` node whose
  deps are satisfied with `suppressStart: true`, which journals
  `starting`→`running` at :277-283 but skips `fire` at :284-287, and `startedAt`
  is left `null` so timeout sweeping cannot resolve it). Mechanically real, but
  `resume()` has **no production caller** — `grep "\.resume("` across `src/` and
  `bin/` hits only vmEngine's own export. Dropped for unreachability, not for
  lack of substance; it is the strongest latent defect in this group if the
  recovery lane is ever wired up.
- **vmEngine writes node state `'cancelled'` directly, bypassing
  `validateTransition` and the journal** (`:245`, `:262`, `:512` —
  `inst.nodes[id].state = 'cancelled'` from `'queued'`, an edge
  `setNodeState`/:178 would reject, with no `appendTransition`). The divergence
  is masked because `ensureInst` seeds node state from the plan cache
  (`:675 state: seed.state ?? 'queued'`) and `resume`'s journal replay only
  overwrites when a transition record exists (`:830 if (derived != null)`).
  The one window where it would bite (crash after the BRANCH's `completed`
  record is journaled but before `persist()` at :797) only manifests through
  `resume()`, which is unreachable. Dropped.
- **vmEngine `persist()` writes `status: planStatus(inst)` and ignores
  `inst.forcedStatus`** (`:214` vs `:895`/`:917`), so an ESCALATE'd plan
  persists `status:'completed'` on disk while the in-memory `state()` reports
  `recovery_required`. Dropped: no fresh-process reader of the plan cache
  exists. `state()`'s file-read fallback (`:902-909`) is only reached for an
  instance absent from memory, and the sole production consumer
  (`shadowRun.runLivePlan` → `engine.state(pi)`) always has the instance in
  memory; `src/cli/commands/vm.js` only prints in-process results (:171, :192).
- **`escalateUnclassified` breaks after the first still-waiting node**
  (`vmEngine.js:576-581`) despite its own comment "mark every still-waiting
  node recovery_required". Production-reachable via `deliver`, but the
  consequence is muted: the one journaled record is enough for
  `planStatus` to return `recovery_required` (`:192`), and `runLivePlan`'s
  `finally` closes the supervisor either way. Comment/behaviour mismatch with
  no proven loss — dropped per the "evidence is thin" rule.
- **`recovery.js:251-258` dead terminal-backfill branch** — guarded by
  `Number.isInteger(stateRec?.exitStatus)` and then tested with
  `stateRec.exitStatus === 'cancelled'`, which an integer can never equal.
  Provably dead, but it is dead *inside* code that C92-E-03 already proves is
  wholly unreachable; reporting it separately would be double-counting.
- **`supervisor.close()`'s uncleared deadline timer** (`:765`
  `new Promise((r) => setTimeout(r, limits.closeWaitMs))` is never
  `clearTimeout`'d, so `close()` can hold the event loop open past its own
  return). The only production `createSupervisor` caller
  (`shadowRun.js:553-560`) already caps `closeWaitMs: 250` and documents the
  behaviour in a comment. No real loss — dropped.
- **`liveness.js` treating a null `lastOutputAt` as fresh** — unreachable:
  `supervisor.js:645` sets `op.lastOutputAt = nowMs()` immediately after a
  successful spawn, before any liveness tick can observe the op.
- **`artifacts.js:60` `fsyncImpl: (h) => h.fsync()`** — a real `FileHandle`
  exposes `.sync()`, not `.fsync()`, so the stream writer's default would throw.
  Unreachable: `supervisor.js` always injects its own `fsyncImpl`, and the only
  other caller (`eventStore.writeRunArtifact`) uses the `.sync()`-tolerant
  `defaultSyncImpl` at `:204-208`.
- **`supervisor` `operations.set` overwriting an in-flight op on a duplicate
  `operationId`** — no production caller reuses an id: `shadowRun`'s
  `liveLaunchSpec` builds `` `${pi}:${nodeId}:a${attempt}` ``, so retries get a
  fresh id.
- **`evaluation.js` importing `../../../scripts/bench/...`** — not a packaging
  break; `package.json` `files` includes `scripts/`.
- **`diagnostics.js:590-595` bundle trim loop re-manifesting a stale
  `manifest.json`** — investigated and refuted: `buildManifest` skips
  `MANIFEST_NAME` when hashing (`manifest.js:63`), so no self-referential stale
  checksum can be emitted. **`trace.status = traceStatus` at `:524`** likewise
  refuted: `buildTraceExcerpt` returns a plain unfrozen object
  (`telemetry.js:390`), so the assignment cannot throw in ESM strict mode.
- **`planCompiler.js:385` `let ids = null` shadowing the outer node-id `Set`,
  and `Object.freeze` on a `Map` (`:446`) not preventing `.set()`** — style and
  theoretical-mutation respectively; neither is reached by a real caller.
- Read and found clean: `liveness.js`, `resourcePolicy.js`, `completionGate.js`,
  `promotion.js`, `evaluation.js`, `qualityComparison.js`, `planLibrary.js`,
  `runtimeSupport.js`, `telemetry.js`.
