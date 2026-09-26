# Cycle C80 — UKit Bug Sweep Report


Date: 2026-09-26 · Base: main · Scope: full codebase (`src/`, `template_project/.claude/`,
`.claude/hooks`, `.claude/skills`, `scripts/`, `bin/`). Read-only audit; no code changed.
Dedup baseline: C78 + C79 archives (24 + 22 bugs already fixed); every entry below was
verified against current code post-C79.

Method: six parallel slice audits (all six sub-agents died on the model rate limit mid-run;
partial leads were recovered and verified by hand) + orchestrator inline sweep of
index CLIs, runtime lock/cache layer, hook scripts, skill scripts, and frontend composables.

---

## BUG-C80-01
- Severity: high
- Location: `template_project/.claude/ukit/index/query-index.mjs:22-80`
- Trigger: any exception inside the top-level `await` chain — `ensureFreshIndex` discovery
  timeout (wedged `.ukit` mount, >DEFAULT_DISCOVERY_DEADLINE_MS repo), `buildCodeIndex`
  artifact-write failure (ENOSPC/EACCES on `.cache/index/`), or the cache touch-write at
  line 42-45 throwing (see BUG-C80-02).
- Trace: `node query-index.mjs` → top-level `await ensureFreshIndex` / `await
  readRecentCacheEntry(touch:true)` → throw → unhandled promise rejection, no
  `main().catch` (compare `route-task.mjs:6030`, `anchor-search.mjs:95`, and the
  repo-side twin `scripts/index/query-index.mjs` which wraps `await main()` in try/catch).
- Root cause: four installed index CLIs run bare top-level `await` in an `else` branch —
  no catch anywhere on the module's async path.
- Evidence: `query-index.mjs:33-61` — no try/catch in file; `route-task.mjs:6029-6033`
  shows the intended pattern; `scripts/index/query-index.mjs` tail shows
  `try { await main() } catch { process.exit(1) }` in the repo twin.
- Impact: CLI dies with an unhandled-rejection stack instead of a clean error/exit code;
  when invoked from a hook, the failure surface is an opaque Node internal error.
- Confidence: CONFIRMED

## BUG-C80-02
- Severity: high
- Location: `template_project/.claude/ukit/index/cache-utils.mjs:63-81`
- Trigger: cache-hit on a non-first entry (`touch:true` path) while the cache file/dir is
  unwritable (EACCES), full (ENOSPC), or the lock dir is claimed by a holder that later
  crashes mid-critical-section and the callback's `writeCacheJson` fails.
- Trace: `readRecentCacheEntry(touch:true)` → `withFileLock` → `withAsyncLock` →
  `return { ok:true, value: await fn() }` (async-lock.mjs:552 — `fn` errors propagate
  through the `finally`, uncaught) → `writeCacheJson` `fs.writeFile`/`fs.rename` throws →
  rejects the *read* API.
- Root cause: asymmetric fix — the sibling `readPromptCacheEntry`
  (`runtime/token-utils.mjs:485-527`) wraps the entire touch-write in try/catch and
  degrades to the in-memory entry (SPEC §5 FR-009: "a full/unwritable cache must never
  reject the read"); `cache-utils.mjs` got the lock but not the catch.
- Evidence: token-utils.mjs:521-527 comment + catch; cache-utils.mjs:63-81 has none.
  Callers `query-index.mjs:42`, `triage.mjs:33`, `resolve-context.mjs:47`,
  `verify-context.mjs:48`, `route-task.mjs:1606` all pass `touch:true` — and only
  route-task wraps the call (`1609`).
- Impact: a *read* of the query/triage/resolve/verify cache can crash the CLI — the
  exact defect class C79 fixed in the prompt-cache lane but left live here.
- Confidence: CONFIRMED

## BUG-C80-03
- Severity: medium
- Location: `template_project/.claude/ukit/index/triage.mjs:22-46`
- Trigger: same throw sources as C80-01 (`ensureFreshIndex`, touch-write, cache write at
  line 40 when `.claude/ukit/` is unwritable).
- Trace: top-level `await triageBug` chain, no `main()` wrapper, no catch — bare
  `if/else` around `await`ed statements.
- Root cause: same missing top-level catch (repo twin `scripts/bug/triage.mjs` has
  `try { await main() } catch { exit(1) }`).
- Evidence: triage.mjs:23-44 — no catch in file.
- Impact: unhandled rejection crash of the bug-triage helper instead of exit 1.
- Confidence: CONFIRMED

## BUG-C80-04
- Severity: medium
- Location: `template_project/.claude/ukit/index/resolve-context.mjs:30-60`
- Trigger: `ensureFreshIndex`/`resolveContext`/`writeRecentCacheEntry` throwing.
- Trace: top-level `else { await ... }` with no catch; `expandHelperContext` result is
  written to cache at line ~54 unconditionally when `!cached`.
- Root cause: missing top-level error boundary.
- Evidence: resolve-context.mjs:32-57 — no catch.
- Impact: same crash class as C80-01 on the context-resolution path invoked by hooks.
- Confidence: CONFIRMED

## BUG-C80-05
- Severity: medium
- Location: `template_project/.claude/ukit/index/verify-context.mjs:33-90`
- Trigger: any throw in `ensureFreshIndex`, `readProjectVerificationFingerprint`,
  `readRecentCacheEntry` (×2), `deriveVerificationPlan`, `resolveContext` (line 131).
- Trace: top-level `await` chain, no catch — same missing boundary.
- Root cause: missing top-level error boundary.
- Evidence: verify-context.mjs:34-89, 130-136 — no catch anywhere.
- Impact: same crash class on the verification-plan lane.
- Confidence: CONFIRMED

## BUG-C80-06
- Severity: medium
- Location: `template_project/.claude/ukit/index/impact-context.mjs:122`
- Trigger: `ensureFreshIndex` (discovery timeout / buildCodeIndex write failure) or
  `resolveImpactContext` throwing.
- Trace: `await main();` at module top level — rejection is unhandled even though
  `main()` exists as a function (unlike C80-01/03/04/05 there is no
  `main().catch(...)` either).
- Root cause: `main()` invoked without `.catch`.
- Evidence: impact-context.mjs:122 vs `post-edit-verify.mjs:254` / `safe-patch.mjs:93`
  in the same directory, which do `main().catch(...)`.
- Impact: same crash class on the impact-context lane.
- Confidence: CONFIRMED

## BUG-C80-07
- Severity: medium
- Location: `template_project/.claude/ukit/index/lib/index-core.mjs:2889-2905` +
  `query-index.mjs:108-134`, `triage.mjs`, `verify-context.mjs:92-118`,
  `impact-context.mjs:61-75` (`ensureFreshIndex` duplicates)
- Trigger: two hook/CLI processes observing a stale index simultaneously (common on
  session start: route-task + query-index fire together).
- Trace: each process → `isIndexStale` → both see stale → both run
  `discoverProjectFiles` + `buildCodeIndex` → both `writeArtifact` (tmp+rename each
  artifact independently) → reader that starts mid-race can observe files.json from
  build A and symbols.json from build B → results computed on a mixed-generation index.
- Root cause: no cross-process build lock — the lock layer (`withFileLock`) serializes
  *cache entries*, but artifact generation itself is uncoordinated, and the five
  artifacts are not committed as one unit.
- Evidence: `buildCodeIndex` (index-core.mjs:213+) has no lock acquisition; artifact
  writes at 2889-2895 rename per-artifact; `ensureFreshIndex` is duplicated in four
  CLIs with no shared mutex.
- Impact: duplicated whole-repo enumeration (CPU/IO spike on every cold session) plus a
  window where query results mix two index generations — wrong/missing matches.
- Confidence: HIGH CONFIDENCE (race verified structurally; mixed-read consequence
  inferred from per-artifact commits — not reproduced live)

## BUG-C80-08
- Severity: medium
- Location: `template_project/.claude/ukit/index/lib/index-core.mjs:2907-2954`
- Trigger: inside one CLI process, `ensureFreshIndex` rebuilds the index *after* another
  module already populated `ARTIFACT_CACHE` / `QUERY_SEARCH_BUNDLE_CACHE` (any code path
  that touches an artifact before the stale check — e.g. two sequential calls in one
  process, or a stale-check that reads artifacts then rebuilds).
- Trace: `readArtifact` memoizes `fs.readFile → JSON.parse` in module-level
  `ARTIFACT_CACHE` keyed by path; `buildCodeIndex` never clears it; post-rebuild
  `queryCodeIndex`/`loadQuerySearchBundle` serves the pre-rebuild snapshot.
- Root cause: process-lifetime artifact memoization with no invalidation on rebuild.
- Evidence: ARTIFACT_CACHE/QUERY_SEARCH_BUNDLE_CACHE/QUERY_SUPPORT_BUNDLE_CACHE Maps at
  2910-2953; no `.delete`/`.clear` on the build path (verified — `buildCodeIndex` writes
  via `writeArtifact`, never touches the caches).
- Impact: queries in the same process return results for the *old* index generation
  right after paying for a rebuild — self-inconsistent freshness within one invocation.
- Confidence: HIGH CONFIDENCE (single-process re-query after rebuild is required to
  trigger; structurally present)

## BUG-C80-09
- Severity: high
- Location: `.claude/skills/frontend-vue/composables/useRequest.js:111-140`
  (and identical copy `template_project/.claude/skills/frontend-vue/composables/useRequest.js`)
- Trigger: any axios failure or `decompressData`/`JSON.parse` throw inside `request()`.
- Trace: `state.loading_count += 1` (line 113) → `await ax.post(...)` throws → `catch { return [] }`
  (line 138) — `loading_count` is never decremented and `state.loading` stays `true`
  forever.
- Root cause: counter decrement lives only on the success path; the catch swallows the
  error without unwinding the loading state (no `finally`).
- Evidence: lines 112-117 increment, 131-136 decrement only on success, 138-140 bare catch.
- Impact: global loading spinner freezes permanently after the first failed request —
  every subsequent request keeps `loading_count > 0`, UI dead-locks visually.
- Confidence: CONFIRMED

## BUG-C80-10
- Severity: high
- Location: same file — `useRequest.js:162-186` (`requestForm`)
- Trigger: upload request failure or decompress/parse throw.
- Trace: identical pattern — `loading_count += 1` at 163-167, decrement only at 177-182
  inside try, bare `catch { return [] }` at 184.
- Root cause: same missing `finally` decrement — separate function, separate site.
- Evidence: lines 162-186.
- Impact: same permanent stuck-loading state via the file-upload lane.
- Confidence: CONFIRMED

## BUG-C80-11
- Severity: high
- Location: same file — `useRequest.js:60-86` (`request_origin`)
- Trigger: custom-endpoint request failure.
- Trace: `loading_count += 1` at 68-71, decrement at 73-76 inside try only, bare
  `catch { return [] }` at 83-85.
- Root cause: same missing `finally` decrement — third distinct site.
- Evidence: lines 67-85.
- Impact: same permanent stuck-loading via the non-/api lane.
- Confidence: CONFIRMED

## BUG-C80-12
- Severity: medium
- Location: `.claude/skills/frontend-vue/composables/useWebSocket.js:74-93,108-118`
  (+ template twin)
- Trigger: normal WebSocket failure sequence — `onerror` fires, then `onclose` fires
  for the same failure.
- Trace: `onerror` → `retryConnection()` (line 92) → `retryCount++` + `setTimeout`;
  `onclose` → `retryConnection()` (line 84) → second `retryCount++` + second
  `setTimeout` → two parallel `connect()` calls land ~together, each opening a socket
  that overwrites `socket.value`; retry budget drains at 2× rate.
- Root cause: two failure handlers both schedule retries with no dedup/arming flag;
  `connect()` overwrites `socket.value` without closing the previous socket.
- Evidence: lines 84, 92 both call `retryConnection`; 108-118 has no in-flight guard.
- Impact: doubled open connections (server sees two subscribers per client), retry
  budget exhausted in half the failures, onmessage handler churn.
- Confidence: CONFIRMED

## BUG-C80-13
- Severity: medium
- Location: same file — `useWebSocket.js:112,131-141`
- Trigger: component unmounts (or `disconnect()`) while a retry `setTimeout` is pending.
- Trace: `setTimeout(connect, RETRY_DELAY)` handle is never stored; `onUnmounted`/
  `disconnect()` closes `socket.value` but cannot `clearTimeout` → timer fires →
  `connect()` creates a fresh `WebSocket(url)` on a dead component.
- Root cause: retry timer handle discarded (`setTimeout(connect, ...)` return value not
  captured); no `cancelled`/`disposed` flag consulted by `connect()`.
- Evidence: line 112 bare `setTimeout`; lines 132-141 cleanup has no `clearTimeout`;
  `connect()` (52+) has no disposed guard.
- Impact: zombie reconnect — a socket the UI abandoned reconnects in the background and
  keeps firing handlers (and keeps its own retry loop alive).
- Confidence: CONFIRMED

## BUG-C80-14
- Severity: medium
- Location: `.claude/skills/frontend-vue/composables/useSession.js:119-139` (+ twin)
- Trigger: `unic_service` in localStorage containing non-JSON (user/extensions wrote to
  it, or a partially-written value), or a JSON object lacking `expiry`/`hash`.
- Trace: `getSession` → `JSON.parse(storedSession)` at line 123 — NO try/catch (unlike
  `getStoredSession` at 20-30 which has one) → throws → propagates to caller; for valid
  JSON missing `expiry`, `expiry.toString()` at line 125 throws TypeError.
- Root cause: inconsistent hardening — the init path catches parse errors, the hot read
  path does not.
- Evidence: getStoredSession try/catch at 20-30 vs bare `JSON.parse`+`expiry.toString`
  at 123-125.
- Impact: corrupt session blob crashes whatever UI flow calls `getSession` (auth
  checks, page guards) instead of returning `undefined`.
- Confidence: CONFIRMED

## BUG-C80-15
- Severity: medium
- Location: `.claude/skills/frontend-vue/composables/indexDBStore.js:110-135` (`getDataIDB`) (+ twin)
- Trigger: `db.transaction([storage],'readonly')` throwing `NotFoundError` — DB exists
  but was created before `storage` joined `storage_list` and `DB_VERSION` never bumped,
  so the objectStore is absent; line 112's `objectStoreNames.contains` guard *does*
  catch that case — but the store-present/transaction-fails case (DB closing,
  `InvalidStateError`, quota/privacy mode) still throws into `catch` at 131, which
  `deleteDatabase`+re-`createStoreIDB` and then **falls off the end without
  resolve/reject**.
- Trace: `await getDataIDB(...)` → transaction throws → catch → promise executor
  returns with no settlement → caller's `await` hangs forever.
- Root cause: catch block recovers the DB but never settles the outer Promise.
- Evidence: lines 110-135 — `resolve` only inside `trans.oncomplete`; catch has no
  `resolve`/`reject`.
- Impact: any offline-cache read failure hangs the awaiting UI code silently.
- Confidence: CONFIRMED (hang) / trigger path is narrow (HIGH on trigger)

## BUG-C80-16
- Severity: medium
- Location: same file — `indexDBStore.js:75-97` (`addDataIDB`)
- Trigger: `objectStore.clear()` failing (quota, abort, `InvalidStateError`) — there is
  no `clearRequest.onerror` handler, so the failure propagates as transaction abort
  with `onsuccess` never firing → outer Promise never settles. Same hang class, write
  lane — data-loss flavor: caller believes write may still land.
- Trace: `addDataIDB` → `clearRequest` error → no handler → executor never resolves.
- Root cause: missing `clearRequest.onerror`/`transaction.onerror` → no settlement.
- Evidence: lines 77-91 — only `onsuccess` wired.
- Impact: hung write promise; silent loss of the intended write.
- Confidence: CONFIRMED (mechanism) / HIGH (trigger)

## BUG-C80-17
- Severity: medium
- Location: `.claude/skills/webapp-testing/scripts/with_server.py:69-74`
- Trigger: any managed server that logs more than the OS pipe buffer (~64 KB on
  Linux/macOS) before readiness or during the test — typical `npm run dev` verbose
  output, a server that dumps a config/error trace.
- Trace: `subprocess.Popen(..., stdout=PIPE, stderr=PIPE)` → nothing ever drains the
  pipes (`process.communicate` never called; command runs at line 88 while pipes fill)
  → server blocks on `write()` → `is_server_ready` port poll times out →
  `RuntimeError` at line 80 — or, if it happens mid-test, server silently stalls.
- Root cause: piped stdio with no reader — classic PIPE deadlock.
- Evidence: lines 69-74 pipe both streams; no reader anywhere in the file.
- Impact: flaky "server failed to start" timeouts on verbose dev servers; hang risk.
- Confidence: CONFIRMED (mechanism is unconditional; only the volume threshold varies)

## BUG-C80-18
- Severity: medium
- Location: same file — `with_server.py:69-74, 94-100`
- Trigger: server command spawns children (`npm run dev` → node + vite/esbuild
  children, `cd backend && python server.py` → shell wraps the real server).
- Trace: `shell=True` → `Popen` PID is `/bin/sh` → cleanup `process.terminate()` sends
  SIGTERM only to the shell; the actual server children are in the shell's process
  group but are never signaled (`killpg`/setsid unused) → ports stay bound after
  "All servers stopped".
- Root cause: terminates the wrapper shell, not the process group.
- Evidence: `Popen(shell=True)` with no `start_new_session`; cleanup uses
  `process.terminate()/kill()` on the shell PID only.
- Impact: orphaned dev servers hold ports across runs → next run fails "address in
  use"; leaked processes after the script exits.
- Confidence: CONFIRMED

## BUG-C80-19
- Severity: medium
- Location: `.claude/skills/docs-manager/init-project-docs.sh:24,37-48`
- Trigger A (sed corruption): `PROJECT_NAME` or `AUTHOR` containing `&`, `/`, `\n`, or
  `|` — sed replacement treats them as metacharacters → corrupted output or sed error
  mid-template.
- Trigger B (silent empty files): templates missing under
  `$HOME/.claude/skills/docs-manager/templates` (skill dir renamed/not synced) — `sed`
  errors print to stderr but `> docs/x.md` still creates an empty file; `set -e` is
  absent, and `rm -rf ./docs` already ran → old docs destroyed, new docs empty.
- Trace: `replace_placeholders` (37-40) unescaped substitution → `sed` fails or emits
  garbage; line 24 `rm -rf ./docs` precedes all writes; redirect creates empty file
  even when sed exits non-zero; no `set -e` (line 1 shebang only).
- Root cause: unescaped sed substitution + unchecked sed exit + destructive
  `rm -rf ./docs` before write success.
- Evidence: lines 24, 37-48; no `set -e`, no `sed` exit check.
- Impact: (A) corrupted generated docs; (B) **data loss** — existing docs/ deleted then
  replaced by empty files.
- Confidence: CONFIRMED

## BUG-C80-20
- Severity: medium
- Location: `.claude/skills/docx/scripts/document.py:640-646,833-836`
- Trigger: `pack_document` (line 646) or `shutil.copytree` (642) raising after
  `mkdtemp` succeeded — corrupt unpacked dir, permission error, validation import
  failure.
- Trace: `__init__` → `self.temp_dir = tempfile.mkdtemp()` → copytree/pack raises →
  constructor propagates → partially-constructed object is garbage-collected →
  `__del__` runs `shutil.rmtree(self.temp_dir)`; but `__del__` only guards
  `hasattr(self,'temp_dir')` — if the exception happened *before* `temp_dir` was set
  this is safe, however on CPython `__del__` of a failed-`__init__` object *does* run
  and cleans up — the real leak: `sys.exc_traceback`/cycles can delay GC indefinitely,
  and on PyPy/alternative runtimes `__del__` timing is non-deterministic; more
  concretely, `Document()` objects kept alive in an interactive session hold
  `temp_dir` for the whole session (each `mkdtemp` dir + full unpacked copytree = a
  copy of the document tree per Document).
- Root cause: resource cleanup tied to `__del__` (non-deterministic) instead of
  context-manager/`close()`; no cleanup if the object is abandoned in a live session.
- Evidence: mkdtemp at 640, copytree at 642 — each Document duplicates the unpacked
  tree; `__del__` at 833-836 is the only cleanup path.
- Impact: temp-dir + file-copy accumulation per Document instance; leaked `docx_*`
  dirs when `__del__` is delayed/skipped (GC cycles, interpreter kill).
- Confidence: HIGH CONFIDENCE (leak mechanism certain; frequency depends on usage
  pattern)

## BUG-C80-21
- Severity: medium
- Location: `.claude/skills/pptx/scripts/rearrange.py:130-134,159-163`
- Trigger: `template_path == output_path` (in-place rearrange — supported branch at
  162) combined with `delete_slide` — or the path-normalization variant: strings
  `"./a.pptx"` vs `"a.pptx"` compare unequal at line 159 even though they resolve to
  the same file, so the template is `shutil.copy2`'d onto itself (`SameFileError` on
  some platforms — crashes before load).
- Trace A (SameFileError): `rearrange_presentation('./t.pptx', 't.pptx', seq)` →
  `template_path != output_path` is True (string compare) → `shutil.copy2` same-file
  → raises on platforms that detect it → presentation never opened.
- Trace B (in-place data loss window): equal paths → `prs = Presentation(template)` →
  delete/reorder mutate in memory → `prs.save(output_path)` rewrites the source; any
  crash between open and save leaves the original template unmodified (OK) — but
  `delete_slide` uses `drop_rel`, and a failure mid-sequence after step-1 duplicates
  leaves a saved file only on success; the sharper defect is Trace A.
- Root cause: string-identity path comparison instead of `os.path.samefile`/resolve.
- Evidence: line 159 `if template_path != output_path:` — literal string compare.
- Impact: crash on common relative/absolute mixed invocation; no same-file
  normalization.
- Confidence: HIGH CONFIDENCE

## BUG-C80-22
- Severity: low
- Location: `.claude/skills/root-cause-tracing/find-polluter.sh:22,29`
- Trigger: test filenames containing whitespace (common under fixtures/snapshots), or
  a `TEST_PATTERN` containing `**` (documented usage `'src/**/*.test.ts'` — `find
  -path` does not implement `**` recursion; `**` behaves like `*`, so only top-level
  segments match as documented… the example pattern `src/**/*.test.ts` with find's
  fnmatch semantics does NOT match `src/a/b/x.test.ts` — `**` is not recursive here).
- Trace: `find . -path "$TEST_PATTERN"` → `**` never crosses `/` in find's `-path`
  (fnmatch with no FNM_PATHNAME would, but find treats `*` as matching `/`… — in
  practice `*` in `-path` DOES match `/`, so `src/**/*.test.ts` requires a literal
  `src/` then at least one dir level — `src/x.test.ts` (zero dirs) does NOT match the
  user's own example pattern) → root-level tests silently excluded; also `for
  TEST_FILE in $TEST_FILES` splits on whitespace → spaced filenames break into bogus
  paths.
- Root cause: `find -path` glob ≠ shell `**` semantics advertised in usage, plus
  unquoted word-splitting in the for loop.
- Evidence: usage line 4 advertises `src/**/*.test.ts`; `find` requires ≥1 directory
  level for `**`; line 29 iterates unquoted.
- Impact: polluter hunt silently skips tests (false "all clean") or misfires on spaced
  names.
- Confidence: CONFIRMED (mechanism) — severity low (dev-tool, wrong-negative)

## BUG-C80-23
- Severity: medium
- Location: `src/core/agentRuntime/supervisor.js:428-473` (spawn→listener gap)
- Trigger: spawned child exits between `spawnImpl` returning (line 433) and listeners
  being attached (`proc.on('exit'...)` at 467-470) — narrow but real for instant-fail
  commands (`/bin/sh -c` with a bad command, ENOENT inside the shell); Node emits
  'exit' asynchronously so the gap is usually safe — the sharper defect: `proc.on('error')`
  also attached late, and a process that exited during the gap leaves `op.exited=false`
  forever if the 'exit' event fired before subscription (possible when the child was
  already reaped: libuv delivers exit synchronously to a queued callback only if a
  listener exists at emit time).
- Trace: `start()` → `transition(op,'starting')` awaits journal write (line 423-426) →
  `spawnImpl` (433) → `artifactWriter.open` I/O (451-455) → **two awaited journal
  writes + fs I/O sit between spawn and listener attach** → `onExit` never called →
  `op.exited` stays false → `scheduleTick` (473) polls a dead process; `processAlive:
  !op.exited` is computed from the flag (tick line 276), not a live `kill(pid,0)`
  check → sample always reports "alive" → wall-timeout `performCancel` eventually
  SIGKILLs `-pgid` — a pgid that may now belong to a *different* process tree (pgid
  reuse) → **SIGTERM/SIGKILL to an unrelated process group**.
- Root cause: listeners attached after awaited I/O post-spawn; liveness derived from
  the exit flag rather than probing the pid; kill targets `-pgid` without revalidating
  that the group is still the owned child.
- Evidence: awaited `transition` (423-426) and `artifactWriter.open` (450-455)
  between spawn (433) and `proc.on('exit')` (470); `tick` builds
  `processAlive: !op.exited` (276) with no pid probe; `killGroup` (229-235) fires
  `kill(-pgid)` unconditionally.
- Impact: op stuck in 'running' until wall timeout; then a signal fired at a possibly
  recycled process group — wrong-process kill hazard; also `operations` map entry
  never terminal → `close()` SIGKILLs the group again.
- Confidence: HIGH CONFIDENCE (event-ordering race verified structurally; libuv
  normally buffers exit only when a listener exists, so the miss is real but timing-
  dependent)

## Rejected candidates (checked, not bugs)
- `pptx/scripts/replace.py` `text_frame.clear()` on every inventoried shape —
  **documented behavior** (header lines 7-9: all shapes cleared unless paragraphs
  specified). Not a bug.
- `gatewayProbe.js` timers — both `setTimeout` handles cleared in `finally` (391, ~485).
- `runtimeScheduler.js:151-162` — timer unref'd, tracked, canceled via `t.cancel()`.
- Observability JSONL parsers — all parse sites wrapped in try/catch (readSegments,
  retention, import, internal, recovery, optimizationKnowledge, projector, support/
  retention, storeBackup, tuning).
- `useWebSocket.js` `setupEventListeners` no-socket case — usability quirk, not a
  runtime defect.
- `bin/ukit` watchdog — ref'd timer intentionally kept, cleared in finally; correct.
- `init-project-docs.sh` `rm -rf ./docs` guarded by interactive confirm — listed
  inside BUG-C80-19 as part of the data-loss path, not separately.

## Cross-cutting notes
- The four/five unprotected index CLIs (C80-01..06) are one defect class — repo-side
  twins in `scripts/` all carry `try { await main() } catch`, proving the installed
  copies regressed/diverged.
- `useRequest` stuck-loading (C80-09..11) is one pattern at three call sites —
  reported separately per instructions.
- Frontend composables ship under `template_project/.claude/skills/frontend-vue/`
  (installed copies) — each bug exists in both `.claude/` and `template_project/`
  copies (verified identical file content for useRequest; same code generator produces
  the rest).
