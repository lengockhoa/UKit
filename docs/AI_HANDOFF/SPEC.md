# SPEC — Cycle C44: EAGAIN write failures, omp socket-closed, stale INDEX.md

Source: user screenshots from an omp session on this repo (2026-09-22) + code
investigation this cycle — including a live reproduction: this very SPEC.md
write failed once with `EAGAIN: resource temporarily unavailable, open
'…/docs/AI_HANDOFF/SPEC.md'` and succeeded on retry. All edits land in
`templates/` only — installed `.claude/`, `.omp/`, `.codex/` copies are
gitignored install artifacts synced by `ukit install`. Changes must not break
Claude Code, Codex, or omp.

## 1. Problem and context

Three observed bugs, one shared root cause family — transient filesystem
errors on the external APFS volume (`/Volumes/KHOA_EXTENAL`, apfs,
PCI-Express) under heavy concurrent metadata churn, plus UKit paths that
surface them raw:

1. **EAGAIN on Write**: `EAGAIN: resource temporarily unavailable, open
   '/Volumes/.../docs/AI_HA…'` — Write calls to `docs/AI_HANDOFF/ACTIVE.md`,
   `PLAN.md`, `SPEC.md` failed; `INDEX.md` succeeded (transient, not a held
   lock). Verified: no `.lock` dirs exist on docs/AI_HANDOFF; UKit uses
   mkdir-based locks (never OS file locks — no flock/fcntl/O_EXLOCK anywhere
   in templates/ or src/); macOS `open(2)` documents EAGAIN only for locked
   slave PTYs, so this is the known transient `open()` EAGAIN macOS returns
   under vnode/metadata pressure — amplified by UKit's own churn (`.lock` dir
   create/remove per state mutation, `.tmp-*` files, payload staging, hook
   spawns). Two UKit-attributable surfaces make it user-facing:
   a) `stale-spec-check.mjs` (fail-closed PreToolUse guard on Edit|Write)
      calls `analyzeTextFile(target)` → `fs.readFile(target)`; a transient
      EAGAIN propagates to `main().catch` → exit 1 → `ukit-bridge.js`
      `translateExecResult` maps non-zero exit on a FAIL_CLOSED script to
      `{block:true, reason: stderr}` → the Write call fails showing the raw
      EAGAIN naming the target file.
   b) The omp Write tool's own `open()` can return the same transient EAGAIN
      (live-reproduced on this SPEC.md write) — harness-level, UKit cannot
      patch it, but UKit must not amplify the pressure and the handoff
      procedure must verify writes landed (FR-008).
2. **omp socket closed**: "The socket connection was closed unexpectedly"
   after ~24min. UKit-attributable part: `ukit-bridge.js` runs **synchronous**
   fs on the omp host event loop — `recordHookErrorDiagnostic` (mkdirSync /
   statSync / readFileSync / writeFileSync / appendFileSync, :384-482),
   `sweepHookErrorsDir` (readdirSync/statSync/rmSync, :413-458),
   `probePayloadIntegrity` (statSync, hook-payload-store.mjs:156-164),
   `sweepStalePayloads` (readdirSync/statSync/rmSync, :172-199). On a stalled
   external mount any of these freezes the whole host loop → keepalive/fetch
   stalls → gateway closes the socket. C43 fixed the *staging* path
   (createPayloadReferenceAsync) but left these sync paths.
3. **Stale INDEX.md**: a session displayed "Updated: 2026-09-21 (C42
   finalized)" after C43 had finalized. INDEX.md is written only by the
   agent's Write tool — no programmatic writer exists (verified: grep across
   src/, templates/). Same class as bug 1: a state-file write was lost to a
   transient error and the pipeline continued without noticing. No read-back
   verification exists anywhere in the handoff procedure docs.

## 2. Goals

- A transient fs error (EAGAIN/EBUSY/EMFILE/ENFILE/ESTALE) inside a UKit hook
  or UKit write path is retried within a bounded budget before failing.
- A hook crash whose stderr is a transient fs error is treated as an
  infrastructure event ("could not verify", loud warning) — never a block
  showing raw errno text. `block-dangerous` stays fail-closed.
- No synchronous fs remains on the omp host event loop in ukit-bridge.js or
  hook-payload-store.mjs (bounded `spawnSync` node probe is exempt — it is
  process-cached and CPU-only).
- Handoff procedure docs require read-back verification of every state-file
  write (INDEX/ACTIVE/RUN/SPEC/PLAN/tasks) so a lost write stops the pipeline
  loudly instead of shipping stale bytes.
- UKit's own metadata churn on the target directory is reduced where cheap:
  lock-dir create/remove already minimal; payload staging already O(1) —
  no further churn reduction in scope beyond the above.

## 3. Non-goals

- Patching omp's own Write tool (harness binary, out of repo). The live
  reproduction proves the Write tool's `open()` itself can EAGAIN — UKit
  cannot retry inside the harness; the UKit-side fixes remove every
  UKit-attributable surface and FR-008 catches the stale-write consequence.
- Adding retries to advisory cache writers that already drop-on-error by
  policy (token-utils prompt-cache/compact-history, task-watchdog state,
  execution-ledger journal) — a lost advisory update is the accepted outcome;
  revisit only if hook-error telemetry shows real loss.
- Changing the mkdir-lock protocol, owner-stamp format, or claim+quarantine
  reclaim (C43 just hardened it).
- RC-3 latency amplifiers and other C43 §2 deferrals not related to these
  bugs.

## 4. User journeys

- Agent calls Write on docs/AI_HANDOFF/PLAN.md during a handoff run →
  PreToolUse chain runs → stale-spec-check reads PLAN.md → transient EAGAIN →
  (before) raw `EAGAIN: resource temporarily unavailable, open '…PLAN.md'`
  shown as the Write's failure; (after) the read is retried inside the hook;
  if it still fails, the guard emits a "could not verify" warning and the
  Write proceeds — the user never sees raw errno text.
- Agent calls Write and the omp Write tool's own `open()` EAGAINs →
  (before) tool call fails, agent may retry or skip silently; (after) the
  handoff procedure's read-back rule forces the agent to verify the write
  landed and retry once — a lost write can no longer ship stale bytes.
- Long omp session on the external volume → PostToolUse chains fire →
  sampled payload sweep / hook-error append runs → (before) sync fs on a
  stalled mount freezes the host loop and the gateway socket dies; (after)
  all such work is async and never blocks the loop.
- Orchestrator finalizes a cycle → writes INDEX.md → (before) a lost write
  ships stale bytes silently; (after) the procedure requires read-back +
  one retry + loud stop on persistent mismatch.

## 5. Functional requirements

- FR-001: Shared transient-fs retry helper.
  - Given: an fs operation that rejects with code EAGAIN, EBUSY, EMFILE,
    ENFILE, or ESTALE.
  - When: `withTransientFsRetry(op, { retries, baseDelayMs, maxDelayMs,
    deadlineMs, signal })` is invoked.
  - Then: the op is retried with jittered exponential backoff until success,
    retries exhausted, or deadline/abort — then the LAST error rethrows.
    Non-listed codes throw immediately (no retry).
  - Error cases: `deadlineMs` elapsed mid-backoff → abort wait, rethrow last
    error; `signal` aborted → rethrow last error (or AbortError if none).
- FR-002: `withAsyncLock` (async-lock.mjs) wraps its fs ops in FR-001 retries
  bounded by the caller's remaining acquisition budget — mkdir parent, mkdir
  lockPath, owner-stamp write, stat, readLockOwner, claim/quarantine
  rm+rename, release rm. A transient EAGAIN must not escape as an untyped
  throw while budget remains; on exhaustion the existing typed
  `{ok:false,reason:'busy'}` or the last error propagates per current
  contract.
- FR-003: `writeFileAtomic` (src/core/fileOps.js) retries temp write, rename,
  EXDEV copyFile+rm on transient codes; EISDIR mapping and EXDEV fallback
  behavior unchanged.
- FR-004: `stale-spec-check.mjs` wraps `analyzeTextFile(resolved.absolute)`
  AND `pathExists(resolved.absolute)` (:69 — same transient-EAGAIN surface,
  Round 1 finding) in FR-001 retry (bounded ~800ms, inside the existing
  UKIT_HOOK_DEADLINE_MS self-deadline). A persistent failure still reaches
  `main().catch` → exit 1, but now carries a wrapped message classifying it
  as transient-fs.
- FR-005: `translateExecResult` (ukit-bridge.js): for a non-zero, non-2 exit
  on a FAIL_CLOSED script whose stderr matches a transient-infra pattern
  (`EAGAIN|EBUSY|EMFILE|ENFILE|ESTALE` in an `open|read|write|mkdir|stat|
  rename` fs-error context), return `{block:false, warning}` — same
  "could not verify" doctrine as infrastructure kinds — EXCEPT scripts in
  TIMEOUT_STAYS_CLOSED (block-dangerous .sh/.mjs), which keep `{block:true}`
  with the stderr reason.
- FR-006: `runScriptChain` transport-failure path: when
  `failClosedOnTransportError` is true AND the captured stderr matches the
  same transient-infra pattern, downgrade the block to a loud warning
  (`{block:false}` + `pi.logger.warn`) — the Edit|Write fail-closed policy
  covers *verdict loss*, not kernel flakes. Payload-integrity failures
  (`payloadProbe !== null`) stay closed — a corrupted staged payload is not
  a transient retryable event.
- FR-007: No `*Sync` fs calls on the omp host loop in ukit-bridge.js:
  `recordHookErrorDiagnostic`, `rotateHookErrorFileIfNeeded`,
  `sweepHookErrorsDir` become async (fs.promises); `probePayloadIntegrity`
  and `sweepStalePayloads`/`maybeSweepStalePayloads` gain async variants in
  hook-payload-store.mjs and the bridge awaits them. The reference returned
  by `createPayloadReferenceAsync` gains `cleanupAsync()` (fsp.rm) and the
  bridge awaits it at the cleanup call site (ukit-bridge.js:567) — the
  existing `cleanup()` uses `fs.rmSync` (hook-payload-store.mjs:86/:129),
  the same host-loop freeze mechanism. Sync exports may remain for
  tests/CLI but must not be called from bridge request paths.
- FR-008: `templates/.claude/commands/ukit/handoff-fullstack.md` and
  `handoff-clear.md` gain a state-file write-verification rule: after every
  Write/Edit to docs/AI_HANDOFF/{INDEX,ACTIVE,RUN,SPEC,PLAN}.md or
  tasks/TASK-*.md, read the file back and confirm the just-written marker
  (e.g. `Updated:` date, `Cycle:` id, `Status:` value); on mismatch or read
  failure retry the write once; on second failure STOP the pipeline and
  report — never continue on unverified state.

## 6. Fullstack scope

### Backend
- `templates/.claude/ukit/runtime/async-lock.mjs` — FR-001 helper (exported)
  + FR-002 application.
- `src/core/fileOps.js` — FR-003 (imports helper from async-lock.mjs, same
  as existing delegation).
- `templates/.claude/ukit/index/stale-spec-check.mjs` — FR-004.
- `templates/.omp/hooks/pre/ukit-bridge.js` — FR-005, FR-006, FR-007 (bridge
  half).
- `templates/.claude/ukit/runtime/hook-payload-store.mjs` — FR-007 (async
  probe/sweep variants).
- `templates/.claude/commands/ukit/handoff-fullstack.md`,
  `templates/.claude/commands/ukit/handoff-clear.md` — FR-008.

### Database / schema / migrations
N/A — no schema.

### API contract
N/A — internal modules; new export `withTransientFsRetry` from
async-lock.mjs and async variants `probePayloadIntegrityAsync`,
`sweepStalePayloadsAsync`, `maybeSweepStalePayloadsAsync` from
hook-payload-store.mjs.

### Frontend UI and state
N/A — CLI/hook surface only; user-visible change is absence of raw EAGAIN
blocks and presence of warning text.

### Integration
- Bridge ↔ runner: unchanged wire format; only verdict translation changes.
- Bridge ↔ payload-store: async variants called with await; sync twins kept
  for non-host callers.
- fileOps.js ↔ async-lock.mjs: same cross-tree import pattern already used
  (`../../templates/.claude/ukit/runtime/async-lock.mjs`).

### Security and permissions
- Fail-open downgrade (FR-005/006) applies ONLY to transient-infra stderr
  patterns; block-dangerous stays closed; payload-integrity stays closed.
- No new file-permission surface; retry helper performs no path handling.

### Performance
- Retry budget: ≤3 retries, base ~15ms, cap ~150ms, hard deadline = caller's
  remaining budget (lock) or ~800ms (stale-spec read). Zero cost on the
  success path (one try/catch).
- Async conversion removes up to O(maxEntries) sync stat/rm bursts from the
  host loop.

### Observability / logging
- FR-005/006 warnings go through `pi.logger.warn` and the existing
  hook-errors diagnostic file (recordHookErrorDiagnostic — now async).
- FR-008 failures are reported in the run transcript + RUN.md cursor.

### Deployment and rollback
- Templates-only; `ukit install` syncs to `.claude/`/`.omp/`. Rollback = git
  revert; no state migration.

## 7. Data model

N/A — no entities. Lock owner format, journal JSONL shapes unchanged.

## 8. API contract

N/A — see §6 API contract note for new export signatures:

```js
withTransientFsRetry(op, { retries = 3, baseDelayMs = 15, maxDelayMs = 150,
  deadlineMs = Infinity, signal } = {}) -> Promise<*>  // rethrows last error
probePayloadIntegrityAsync(reference) -> Promise<null|'missing'|'partial'>
sweepStalePayloadsAsync(dir, opts) -> Promise<{sampled,scanned,removed}>
maybeSweepStalePayloadsAsync(dir, opts) -> Promise<{sampled,scanned,removed}>
reference.cleanupAsync() -> Promise<void>  // fsp.rm force; on references
  // from createPayloadReferenceAsync only
```

## 9. UI behavior

N/A — no UI. User-facing copy: warning text must name the script, the
transient classification, and "treated as could-not-verify, not a block".

## 10. Edge cases

- EAGAIN on the lock-dir `mkdir` itself vs EEXIST contention — retry only
  transient codes; EEXIST keeps the existing contend path.
- Retry deadline shorter than one backoff → abort immediately, rethrow.
- Persistent EAGAIN (volume truly wedged) → hook still exits non-zero, but
  FR-005/006 convert the user-facing result to a warning, not a block — the
  session continues degraded instead of every Write bricking.
- Sync-variant callers of probePayloadIntegrity/sweepStalePayloads (tests,
  CLI) keep working — sync exports retained.
- Staged-payload removal on the host loop: `cleanup()`'s `fs.rmSync` can
  freeze the loop on a stalled mount exactly like the sweep/probe paths —
  the bridge must await `cleanupAsync()` instead.
- `spawnSync` node-executable probe stays sync (process-cached, no fs on
  project volume).
- Write-tool-level EAGAIN (harness, not UKit) — residual; FR-008's read-back
  catches the stale-write consequence.

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| withTransientFsRetry | success-first-try; EAGAIN→retry→success; non-transient throws immediately; deadline aborts; signal aborts | tests/hooks/transientFsRetry.test.js (new) |
| withAsyncLock | EAGAIN on lockPath mkdir retried then acquired; persistent EAGAIN → typed busy or last error, never unlocked run | tests/hooks/asyncLock.test.js (extend) |
| writeFileAtomic | EAGAIN on rename retried → committed; EISDIR mapping preserved | tests/core/fileOpsTransientRetry.test.js (new) |
| stale-spec-check | analyzeTextFile EAGAIN×2 then ok → verdict produced (regression: pre-fix exits 1) | tests/hooks/transientFsRetry.test.js |
| translateExecResult | fail-closed script exit 1 + EAGAIN stderr → warning not block; block-dangerous same stderr → still block; exit 1 + non-transient stderr → still block | tests/hooks/ompHookBridge.test.js (extend) |
| runScriptChain transport | Edit|Write transport failure + EAGAIN stderr → warning; payloadProbe!=null → still block | tests/hooks/ompHookBridge.test.js (extend) |
| payload-store async | probe/sweep async variants return same results as sync; `cleanupAsync` removes staged file via async fs (no `*Sync` in async-variant body); bridge request path uses async variants | tests/hooks/task008StagingSessionCodex.test.js (extend) |
| command docs | verification rule present in both command files | tests/consistency/ doc-contract coverage or manual grep |

## 12. Acceptance criteria

- [ ] `yarn test` green; targeted new/extended tests pass.
- [ ] `node --check` clean on every touched .mjs/.js.
- [ ] `grep -n "Sync" templates/.omp/hooks/pre/ukit-bridge.js` shows only the
      spawnSync node-probe (and comments); `createPayloadReferenceAsync`'s
      body (incl. `cleanupAsync`) contains no `*Sync` call.
- [ ] Simulated EAGAIN (mocked fs) on stale-spec-check target read → Write
      verdict is a warning, not a block.
- [ ] Handoff command docs contain the read-back verification rule.

## 13. Migration / upgrade steps

N/A — templates sync on next `ukit install`; no user action.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| Is the EAGAIN from omp's Write tool itself or from a UKit hook? | Both surfaces fixed: UKit hook crash→block path and UKit write paths get retries + fail-open translation; harness-level residual recorded | Live reproduction on this SPEC.md write proves the Write tool's `open()` EAGAINs; stale-spec-check crash produces the identical user-facing shape and is UKit-attributable |
| Retry budget inside locks? | Bounded by caller's remaining acquisition budget | A retry must never extend a hook past its deadline — same doctrine as C43 |
| Fail-open on transient stderr for fail-closed guards? | Yes, except block-dangerous and payload-integrity | A kernel flake produced no verdict; C43's anti-freeze doctrine already treats no-verdict as could-not-verify |
| Keep sync exports of probe/sweep? | Yes | Tests/CLI may rely on them; only bridge request paths must go async |
| Wrap `pathExists` in stale-spec-check too (Round 1 minor finding)? | Yes — same retry helper, one extra line | It is the same transient-EAGAIN surface as `analyzeTextFile`; without the wrap a crash there still exits 1, only backstopped by FR-005's fail-open translation |

## 15. Review checklist

- [x] Mọi FR testable (Given/When/Then hoặc command).
- [x] Mọi layer fullstack được cover hoặc ghi N/A có lý do.
- [x] Không còn instruction mơ hồ.
- [x] Dependencies giữa các phần đã ghi rõ (§6 Integration).
- [x] Legacy/unfinished work từ Phase 0 sweep đã được tính vào (OMP-4
      deferral from C43 §2 is FR-005/006; INDEX empty, no stale tasks).
