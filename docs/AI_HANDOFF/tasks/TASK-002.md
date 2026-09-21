# TASK-002 — omp bridge resilience: transient-infra fail-open + de-sync host loop

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-005, FR-006, FR-007; §8 signatures; §10 edge cases
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Two fixes in the omp bridge layer: (a) a hook crash or transport failure
whose stderr is a transient fs error (EAGAIN/EBUSY/EMFILE/ENFILE/ESTALE)
degrades to a loud "could not verify" warning instead of a Write block
showing raw errno text — this is the C43-deferred OMP-4; (b) remove every
synchronous fs call from the omp host event loop so a stalled external
mount can no longer freeze the host and kill the gateway socket.

## Target Files

- `templates/.omp/hooks/pre/ukit-bridge.js` —
  - `translateExecResult` (~:340-347): before the fail-closed
    `{block:true, reason: stderr}` branch, detect transient-infra stderr
    (regex over `EAGAIN|EBUSY|EMFILE|ENFILE|ESTALE` in an fs-error context —
    e.g. `/(EAGAIN|EBUSY|EMFILE|ENFILE|ESTALE)[: ,]/` combined with
    `/(open|read|write|mkdir|stat|rename|unlink|rm)/i` or the Node
    `resource temporarily unavailable` phrasing) → return
    `{block:false, warning}` naming the script + transient classification +
    "treated as could-not-verify, not a block". EXEMPT:
    `TIMEOUT_STAYS_CLOSED` scripts (block-dangerous .sh/.mjs) keep
    `{block:true}`.
  - `runScriptChain` transport-failure path (~:589-648): when
    `failClosedOnTransportError` is true AND `diagnostic.stderrExcerpt`
    matches the same transient-infra pattern → `{block:false}` +
    `pi.logger.warn` instead of block. `payloadProbe !== null` stays closed.
  - De-sync host loop: `recordHookErrorDiagnostic` (:466-482),
    `rotateHookErrorFileIfNeeded` (:384-408), `sweepHookErrorsDir`
    (:413-458) → async via `fs.promises` (mkdir/stat/readFile/writeFile/
    appendFile/readdir/rm); update call sites to await (or fire-and-forget
    with `.catch(()=>{})` where the result is unused — diagnostics are
    async variant. `schedulePayloadSweep` (:521-529) → call the async
    sweep variant. `payloadReference.cleanup()` (:567) → await the new
    `cleanupAsync()` on the reference (its `fs.rmSync` is the same
    host-loop freeze mechanism — Round 1 finding). `spawnSync` node
    probe (:492) stays sync (process-cached, CPU-only).
- `templates/.claude/ukit/runtime/hook-payload-store.mjs` — add async twins:
  `probePayloadIntegrityAsync` (fs.promises.stat),
  `sweepStalePayloadsAsync` (fs.promises.readdir/stat/rm),
  `maybeSweepStalePayloadsAsync` (same sampled gate). The reference
  returned by `createPayloadReferenceAsync` gains `cleanupAsync()`
  using `fsp.rm(finalPath, {force:true})` — the existing sync
  `cleanup()` (rmSync at :86 and :129) must NOT be called from the
  bridge request path. Keep the sync exports unchanged for tests/CLI.

## Progress

<!--
Milestone landing (mandatory): append a Progress entry every `handoff.milestoneIntervalMin`
(default 5) wall-clock minutes AND at each RED → GREEN → verify milestone. Format is fixed so
`src/core/taskProgressGuard.js` can audit it:

  - <ISO-8601 local timestamp, e.g. 2026-09-12T10:30+07:00> · milestone: <name> · last-green: <what passed, e.g. tests/core/x.test.js 6/6> · files: <comma-separated paths> · drift: none|<one line why>
-->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | `translateExecResult('stale-spec-guard.sh', {code:1, stderr:"Error: EAGAIN: resource temporarily unavailable, open '/x/PLAN.md'"})` | `{block:false}` + warning containing 'could not verify' or 'infrastructure' — NOT block with raw EAGAIN | fail-closed script, exit 1, EAGAIN stderr |
| 2 | edge (policy) | `translateExecResult('block-dangerous.mjs', {code:1, stderr:'EAGAIN…'})` | `{block:true}` — never fails open | same stderr, TIMEOUT_STAYS_CLOSED script |
| 3 | edge (error-class) | `translateExecResult('stale-spec-guard.sh', {code:1, stderr:'BLOCKED: stale spec…'})` | `{block:true}` — non-transient stderr still blocks | real verdict-like stderr |
| 4 | regression | `runScriptChain` Edit|Write transport failure with EAGAIN stderr | `{block:false}` + pi.logger.warn called | execResult {code:1, stderr:'EAGAIN…'}, failClosedOnTransportError=true |
| 5 | edge (policy) | transport failure with `payloadProbe='missing'` | `{block:true}` — integrity failure stays closed | staged payload removed mid-chain |
| 6 | unit (parity) | `probePayloadIntegrityAsync` / `sweepStalePayloadsAsync` | same return values as sync twins on identical fixtures | tmp dir with fresh + stale payload files |
| 7 | edge (concurrency) | `recordHookErrorDiagnostic` async append under parallel calls | no throw, file contains both rows | two concurrent diagnostics, tmp projectRoot |
| 8 | regression (de-sync) | `cleanupAsync()` on a file-mode reference from `createPayloadReferenceAsync` | staged file removed via async fs; reference object's async cleanup path contains no `*Sync` call (assert by removing file + grep of function source) | tmp dir, over-cap payload |

## Test Files

- `tests/hooks/ompHookBridge.test.js` — cases 1–5, 7 (extend; file already
  imports the bridge module and mocks pi).
- `tests/hooks/task008StagingSessionCodex.test.js` — cases 6, 8 (extend; file
  already covers payload-store staging).

## Verification Commands

```bash
yarn test tests/hooks/ompHookBridge.test.js
yarn test tests/hooks/task008StagingSessionCodex.test.js
node --check templates/.omp/hooks/pre/ukit-bridge.js
node --check templates/.claude/ukit/runtime/hook-payload-store.mjs
grep -n "Sync" templates/.omp/hooks/pre/ukit-bridge.js   # expect only spawnSync probe + comments
awk '/export async function createPayloadReferenceAsync/,/^}$/' templates/.claude/ukit/runtime/hook-payload-store.mjs | grep -n "Sync"   # expect: no output — async variant incl. cleanupAsync uses fsp only
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (cases 1, 4, 6 RED on pre-fix code).
- [ ] Không regression ở suite liên quan (`yarn test` green).
- [ ] `grep "Sync" ukit-bridge.js` → only the spawnSync node probe remains;
      `createPayloadReferenceAsync` body (incl. `cleanupAsync`) contains no
      `*Sync` call — the rmSync survivor at :129 is converted.
- [ ] block-dangerous and payload-integrity paths still fail closed.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)` — does not use TASK-001's retry helper (translation +
  async conversion, not retry).
- Produces:
  - `probePayloadIntegrityAsync(reference) -> Promise<null|'missing'|'partial'>`
  - `sweepStalePayloadsAsync(dir, opts) -> Promise<{sampled,scanned,removed}>`
  - `maybeSweepStalePayloadsAsync(dir, opts) -> Promise<{sampled,scanned,removed}>`
  - `reference.cleanupAsync() -> Promise<void>` on references from
    `createPayloadReferenceAsync` (fsp.rm force; sync `cleanup()` retained
    for tests/CLI, never called from the bridge request path)
  - `recordHookErrorDiagnostic(projectRoot, sessionId, diagnostic, opts) -> Promise<void>`
  - `sweepHookErrorsDir(dir, opts) -> Promise<{scanned,removed}>`
  (all exported from their existing modules; sync twins retained)

---

## Discussion

### 2026-09-22 · planner · devin/swe-2

This task is the C43-deferred OMP-4 (flagged HIGH in the C43 plan review:
"Edit|Write fail-closed transport under lock contention") plus the
host-loop de-sync that explains the socket-closed bug. The transient-infra
detection must be conservative: match the errno code AND an fs-syscall
context word so a genuine block reason containing e.g. "again" in prose
never downgrades. Executor: put the pattern in ONE const
(`TRANSIENT_INFRA_STDERR_RE`) used by both translateExecResult and
runScriptChain — no duplicated regexes. For the async conversion, prefer
`await` on the request path only where ordering matters
(probePayloadIntegrity before cleanup); diagnostics/sweeps may be
fire-and-forget with `.catch(()=>{})` since they are advisory — but the
call must still be async fs, never *Sync.

### 2026-09-22 · planner revision · devin/swe-2 (Round 1 findings)

Applied plan-review Round 1: `payloadReference.cleanup()` (bridge :567)
invokes `fs.rmSync` inside the reference built by
`createPayloadReferenceAsync` (hook-payload-store.mjs:129) — same
stalled-mount host-loop freeze as the sweep/probe paths. Added
`cleanupAsync()` (fsp.rm) to the async reference + await at the call
site, case 8, and extended the de-sync verification to grep the async
variant's body (the bridge-only grep could not see this survivor).

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
