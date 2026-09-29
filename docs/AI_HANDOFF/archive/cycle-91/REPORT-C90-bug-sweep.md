# Cycle C90 — UKit Bug Sweep Report

Date: 2026-09-28 · Base: main · Scope: full codebase (`src/`, `template_project/.claude/`,
`.claude/hooks`, `.claude/skills`, `scripts/`, `bin/`). Read-only audit; no code changed.

Dedup baseline: C80 report (23 bugs, verified against current code — installed
`.claude/ukit/index/` copies show partial backports; see BUG-C90-19) plus the
C78/C79 archives. Method: six parallel slice scouts (2 waves; wave 1 died on model
rate-limit, wave 2 completed all six slices) + orchestrator inline verification of
every finding (each bug below was re-checked against the code it cites) + targeted
inline sweep of hook stdin staging, atomic writers, git-hook generation, and memory
store locking.

---

## BUG-C90-01
- Severity: high
- Location: `template_project/.claude/ukit/index/safe-patch.mjs:57` and identical
  installed copy `.claude/ukit/index/safe-patch.mjs:57`
- Trigger: `newString` containing `$&`, `$'`, `$\``, `$1`, `$<name>` — literal
  patch text with a dollar-sign sequence (e.g. JS template-literal `${x}`,
  shell `$()`, regex replacement strings).
- Trace: `applySafePatch` → `beforeProfile.text.replace(oldForProfile,
  newForProfile)` → `String.replace` interprets `$`-sequences in the string
  replacement argument → file gets substituted text, not the caller's text.
- Root cause: `String.replace(search, string)` treats `newString` as a
  replacement *pattern*; the literal form requires `replace(old, () => new)`
  or `$$` escaping.
- Evidence: line 57 `const nextText = beforeProfile.text.replace(oldForProfile,
  newForProfile);` — verified live: `"aXb".replace("X","Y$&Z")` → `aYXZb`.
- Impact: patch tool writes corrupted content — wrong text lands in user files,
  silently (patch reports `status:'patched'`).
- Confidence: CONFIRMED (reproduced semantics)

## BUG-C90-02
- Severity: medium
- Location: `src/core/memory/migrate.js:126-129,231-235` (+ lazy gate
  `storeV2.js:50-51`, CLI `src/cli/commands/memory.js:240-242`)
- Trigger: legacy memory contains a corrupt JSON file; `ukit memory migrate`
  runs (or lazy v2 read triggers it).
- Trace: `collectLegacySources` → corrupt files counted in `corruptFiles`
  (hasLegacyContent treats them as content) → migration merges valid records →
  unconditionally writes `migrated-from-v1.json` marker → `needsMigration`
  returns false forever after.
- Root cause: marker write has no skipped/corruption guard despite the code's
  own contract (line ~29 comment: corrupt files "keep needsMigration true").
- Evidence: `hasLegacyContent` includes `corruptFiles > 0`; `writeJson(markerPath…)`
  at ~231 unconditional; CLI prints "Nothing to migrate" while marker written.
- Impact: corrupt legacy records are permanently dropped from v2 — fixing the
  file later never retries; silent data loss.
- Confidence: CONFIRMED

## BUG-C90-03
- Severity: medium
- Location: `src/index/gitHooks.js:11-12,42-43,116-123`
- Trigger: `ukit index hooks install|remove` inside a linked git worktree
  (`.git` is a file, not a dir) or a repo with `core.hooksPath` set.
- Trace: dispatch → `installIndexRefreshHooks` → hardcoded
  `<root>/.git/hooks` → `ensureHooksDir` stat fails → throws
  "No .git/hooks directory found."
- Root cause: hooks dir derived from `.git` directory layout instead of
  `git rev-parse --git-path hooks` / `git config core.hooksPath`.
- Evidence: literal `path.join(projectRoot,'.git','hooks')` at both call sites;
  `ensureHooksDir` converts any failure to the same throw.
- Impact: hook install/remove is broken on all worktree layouts — exactly the
  layout the handoff pipeline itself creates (`.worktrees/task-*`).
- Confidence: CONFIRMED

## BUG-C90-04
- Severity: high
- Location: `.claude/hooks/block-dangerous.mjs:198-223,302` (and
  `template_project/.claude/hooks/block-dangerous.mjs` identical)
- Trigger: command with shell quote-concatenation in the executable name —
  `r''m -rf /path`, `r""m -rf ~`, `\rm -rf x` variants.
- Trace: Bash PreToolUse → `evaluate` → `scan.split(/[;&|\n]/)` →
  `basename(tokens[0]) !== 'rm'` → segment skipped; `RM_WORD_RE` requires
  contiguous `rm` — `r''m` doesn't match; returns pass verdict.
- Root cause: token-0 literal comparison never models shell quote removal /
  backslash escaping before word formation.
- Evidence: line ~222 `if (basename(tokens[0] || '') !== 'rm') continue;`;
  `RM_WORD_RE` at 123 needs literal `rm`. `r''m` is a single shell word `rm`.
- Impact: destructive `rm -rf` outside the safe allowlist bypasses the deny
  gate — data-loss class on the shipped fail-closed hook.
- Confidence: CONFIRMED (static; parser verified by reading)

## BUG-C90-05
- Severity: medium
- Location: `template_project/.claude/ukit/runtime/output-compression.mjs:339-344,541`
- Trigger: two compressed tool outputs with same command+summary+profile+
  exitCode but different raw stdout/stderr.
- Trace: `persistRawOutput` → `buildRecoveryFileName` hashes only
  command/summary/profile/exitCode → identical filename → second `writeFile`
  overwrites → `output-history` recovery hints for the first now serve the
  second's bytes.
- Root cause: recovery filename identity excludes the raw content it stores.
- Evidence: hash inputs at :339-344; unconditional `fs.writeFile` at :541.
- Impact: `- Full output:` recovery hint returns the wrong capture — silent
  recovery-data corruption.
- Confidence: CONFIRMED

## BUG-C90-06
- Severity: medium
- Location: `template_project/.claude/ukit/runtime/token-utils.mjs:591-604`
- Trigger: two hook processes (parallel tool calls) recording compaction in
  the same project concurrently.
- Trace: `recordCompaction` → read `compact-history.json` → prepend row →
  atomic writeJson — no `withFileLock`. Two processes interleave read→write
  and one update is lost.
- Root cause: runtime mirror performs lock-free read-modify-write; the source
  twin `src/core/compact/index.js:265-279` explicitly locks the same mutation.
- Evidence: recordCompaction body has no lock call; source uses `withFileLock`.
- Impact: concurrent compaction-history entries silently dropped.
- Confidence: CONFIRMED

## BUG-C90-07
- Severity: medium
- Location: `template_project/.claude/ukit/runtime/memory-freshness.mjs:52-60,64-87`
- Trigger: a memory file-evidence locator pointing at a project-internal
  symlink whose target is outside the project, with a `sha1:` or `fs:`
  fingerprint.
- Trace: `reinject-context` → `resolveRecordFreshness` → `checkFileEvidence` →
  lexical `resolveLocator` passes containment → `sha1Fingerprint`/`fsp.stat`
  follows the symlink → external file hashed/read.
- Root cause: runtime mirror omits the source's `lstat` + `realpath`
  containment check (`src/core/memory/memoryFreshness.js:62-72`).
- Evidence: runtime `checkFileEvidence` has no lstat/symlink branch; source
  twin comments "Symlink defense (SPEC §14)".
- Impact: hook follows project symlinks out of the workspace — reads and
  hashes arbitrary external files (content never leaves the box, but full-file
  reads run inside the hook deadline and out-of-tree freshness verdicts are
  produced).
- Confidence: CONFIRMED

## BUG-C90-08
- Severity: high
- Location: `src/core/agentRuntime/supervisor.js:288-292,596-617`
- Trigger: journal append for the `starting` transition fails (disk error,
  ENOSPC, locked artifact writer).
- Trace: `start()` → `transition(op,'starting')` → `enqueue` →
  `op.chain.then(fn).catch(err => op.chainError = err)` → chain resolves →
  `start()` proceeds to `spawnImpl` → child performs the side effect with no
  durable start record; `chainError` is never read on any production path.
- Root cause: journal persistence errors are swallowed into `op.chainError`
  and never checked before the side effect is released.
- Evidence: `enqueue` only assigns `chainError`; grep shows no consumer;
  `spawnImpl` at :617 runs unconditionally after the resolved await.
- Impact: a crash after spawn leaves recovery blind to a live side-effecting
  child — unsafe replay/duplicate execution.
- Confidence: CONFIRMED

## BUG-C90-09
- Severity: medium
- Location: `src/decision/client.js:234-245,397-404`
- Trigger: decision gateway returns response headers but the body stalls
  (slow/livelocked connection).
- Trace: `requestBatch` → `postWithDeadline` → `finally { clearTimeout }` on
  transport resolve → `readResponseBody(res)` awaits `res.text()`/`res.json()`
  with no abort and no deadline.
- Root cause: the AbortController timer covers only header acquisition;
  response-body consumption is unbounded.
- Evidence: timer cleared at :245; body read at :399 has no signal/race.
- Impact: decision-plane routing can hang the caller indefinitely instead of
  returning its typed timeout fallback — the documented contract is a bounded
  wait.
- Confidence: CONFIRMED

## BUG-C90-10
- Severity: medium
- Location: `src/core/observability/adapters/ingest.js:372,561-563`
- Trigger: `ukit telemetry collect` overlapping an automatic self-improve
  telemetry pass (or any two collectors) for the same project.
- Trace: both callers → `loadCursors` (same snapshot) → both emit the same
  source rows → each `saveCursors` → one cursor document wins; the other's
  emitted rows are re-emitted again next run.
- Root cause: the load→emit→save sequence has no shared lock; atomic rename
  protects file integrity, not transaction serialization.
- Evidence: no `withFileLock`/`withAsyncLock` anywhere in ingest.js; both
  `telemetry.js` and `selfImprove.js` call `ingestStoredTelemetry`.
- Impact: duplicate semantic telemetry rows plus lost cursor updates —
  "one row, one emission" contract broken under concurrency.
- Confidence: CONFIRMED

## BUG-C90-11
- Severity: high
- Location: `src/cli/commands/memory.js:487-491,517-518`
- Trigger: `ukit memory promote` hits any non-ENOENT read error on an existing
  `docs/MEMORY.md` (EACCES, transient I/O, EBUSY) while the file is writable.
- Trace: `fs.readFile` throws → catch sets `existing = ''` → learned block
  computed over empty content → `writeTextAtomic` publishes `block\n` → whole
  document replaced.
- Root cause: all read errors are treated as "file absent"; only ENOENT means
  absent.
- Evidence: catch at :490 unconditionally substitutes `''`; write at :518 is
  unconditional.
- Impact: user documentation silently destroyed by a promotion run — data loss.
- Confidence: CONFIRMED

## BUG-C90-12
- Severity: high
- Location: `.claude/hooks/handoff-model-guard.sh:348` (same in template copy)
- Trigger: `git push` during a handoff cycle whose INDEX rows use the current
  `TASK-Cxx-NNN` id form.
- Trace: PreToolUse Bash → matches `git push` → reads INDEX.md →
  `matchAll(/TASK-\d+/g)` → `TASK-C89-001` does NOT match → `taskIds = []` →
  per-task verdict/model-tier validation loop is a no-op → push permitted.
- Root cause: id extractor predates the cycle-prefixed task-id format;
  current INDEX (`docs/AI_HANDOFF/INDEX.md` rows) uses `TASK-C88-001`,
  `TASK-C89-001`.
- Evidence: regex at :348 vs live INDEX rows (`TASK-C88-001`, `TASK-C89-001..007`).
- Impact: the model-tier push gate silently does nothing on every modern
  cycle — reviewed/executor model isolation is unenforced at the only
  enforcement point.
- Confidence: CONFIRMED

## BUG-C90-13
- Severity: low
- Location: `.claude/skills/pptx/scripts/thumbnail.py:93,284-294`
  (+ template twin)
- Trigger: `thumbnail.py deck.pptx --cols 0` (or negative).
- Trace: `cols = min(args.cols, MAX_COLS)` keeps 0 → `max_images_per_grid = 0`
  → `range(0, len, 0)` raises `ValueError` → outer handler exits 1 with no
  thumbnails and an internal-error message.
- Root cause: only the upper bound is clamped; lower bound never validated
  (documented range is 3-6).
- Evidence: lines 93-95 cap above only; `range(..., max_images_per_grid)` at
  ~292 requires step > 0.
- Impact: run fails cryptically instead of rejecting the bad option; cosmetic
  severity but a real crash path.
- Confidence: CONFIRMED

## BUG-C90-14
- Severity: high
- Location: `template_project/.claude/ukit/runtime/hook-input.sh:240-253,257-285`
  (+ `.claude/ukit/runtime/hook-input.sh` twin)
- Trigger: truncated hook payload (staging cap hit) where `tool_input`
  contains a nested object carrying a key with the same name as the field
  being salvaged, appearing before the top-level field — e.g.
  `{"tool_input":{"nested":{"command":"echo hi"},"command":"<dangerous>"…`
- Trace: `block-dangerous.sh` → `ukit_salvage_tool_field file tool_input.command`
  → `findKey` returns the FIRST `"command":` match — the nested `"echo hi"`
  key (preceded by `{`) — → salvaged value = `echo hi` → gate scans the wrong
  string and passes.
- Root cause: `findKey` performs flat `indexOf` scans, not structural
  descent — a same-named nested key earlier in `tool_input`'s object shadows
  the real field.
- Evidence: reproduced — parser returned `echo hi` for
  `{"tool_input":{"nested":{"command":"echo hi"},"command":"SAFE_OUTER"}}`.
  Callers: block-dangerous (`tool_input.command`), protect-files
  (`tool_input.file_path`), sensitive-data-guard (field scan).
- Impact: fail-open on the deny gates exactly in the path where the gate is
  the last line of defense (salvage exists only when the payload is already
  damaged) — destructive command/path escapes the check.
- Confidence: CONFIRMED (mechanism reproduced); trigger HIGH CONFIDENCE
  (needs a same-named nested key before the real one — plausible for
  `command`/`file_path`, less so for exotic fields)

## BUG-C90-15
- Severity: low-medium
- Location: pid-keyed temp names at `src/core/agentRuntime/eventStore.js:73`,
  `src/learning/tunedOverlay.js:70`, `src/learning/selfImprove.js:71`,
  `src/learning/tuning.js:66`, `src/diagnostics/{failurePatterns,feedbackEvents,
  skillAccuracy}.js`, `src/core/observability/emit/crash.js:282`,
  `src/cli/commands/decision.js:77`
- Trigger: two overlapping async `writeFileAtomic`-style calls on the same
  target within one process (e.g. concurrent `applyTuning` + tuning write, or
  parallel `writeOperationState` for the same op).
- Trace: both open `${target}.tmp-${process.pid}` → same tmp path → one
  truncates while the other writes → EBADF/partial content → rename publishes
  a torn document or throws.
- Root cause: temp name contains only the pid — no per-call entropy; sibling
  code uses `-${Math.random()}` suffixes (`ingest.js:106`, `memory.js:477`,
  `tierSelection.js:228`), proving the convention.
- Evidence: literal `${filePath}.tmp-${process.pid}` at each site.
- Impact: corrupted JSON state file (recoverable caches mostly) or thrown
  writes; eventStore's is a cache (journal is truth) so blast radius is small.
- Confidence: HIGH CONFIDENCE (same-process overlap is the narrow part;
  mechanism certain)

## BUG-C90-16
- Severity: medium
- Location: `template_project/.claude/ukit/runtime/compact-threshold.mjs:796-808,1230-1255`
- Trigger: a compact-pressure writer with no resolvable session id (payload
  lacks `session_id`, config lacks `sessionId`) writing while other live
  sessions have records.
- Trace: `mutateCompactPressureState` → `pickPressureSession(sessions, null)`
  → returns the NEWEST session's record → mutator bumps it →
  `sessions[id] = normalized` writes the bump into a *different* session's
  slot → `projectPressureDocument` spreads that record at top level.
- Root cause: sessionless fallback mutates the newest sibling record instead
  of a dedicated bucket; cross-session token accounting corruption.
- Evidence: `pickPressureSession` newest-first fallback at :806-808; write at
  :1239 stamps the picked (foreign) id.
- Impact: one session's prompt/output tokens accrue onto another session's
  pressure record → the hard-cap gate can block the wrong session or release
  the one actually over cap.
- Confidence: CONFIRMED

## BUG-C90-17
- Severity: medium
- Location: `src/index/gitHooks.js:70-79` (`buildManagedBlock`)
- Trigger: every `git commit`/`merge`/`checkout` in a repo with the index
  auto-refresh hooks installed.
- Trace: hook runs `node "$ROOT/.claude/ukit/index/refresh-index.mjs"
  >/dev/null 2>&1 || true` — synchronous, no timeout, no `&`. After a commit
  the index is by definition stale → `buildCodeIndex` enumerates the whole
  repo inside the git hook; a wedged filesystem/enumeration hangs `git commit`
  with no deadline.
- Root cause: generated hook lacks a deadline and doesn't background the
  rebuild (unlike every other UKit hook, which arms UKIT_HOOK_DEADLINE_MS).
- Evidence: block at :71-78 — no timeout wrapper, no trailing `&`.
- Impact: slow (full rebuild per commit) to unbounded hang of a user-facing
  git operation; on huge repos every commit stalls.
- Confidence: CONFIRMED

## BUG-C90-18
- Severity: medium
- Location: installed `.claude/ukit/index/{query-index,triage,resolve-context,
  impact-context}.mjs` vs `template_project/.claude/ukit/index/` twins
- Trigger: the C80 unprotected-top-level-await class (BUG-C80-01..06) was
  patched into the INSTALLED copies (`else try {` + `catch (error)` present at
  query-index:32/82, triage:25/58, resolve-context:34/67, impact-context:125-127)
  but NOT into `template_project/` — the source of truth every `ukit
  install`/`update` re-renders from.
- Trace: `ukit install` re-renders `.claude/ukit/` from `template_project/` →
  all five fixed copies revert to the bare-await versions → bug class
  resurrects.
- Root cause: fixes were applied to installed mirrors instead of the template
  (or the template regressed); `scripts/install/sync-installed-mirror.mjs`
  exists to prevent exactly this drift.
- Evidence: `grep -c 'try'` in template CLIs shows `query-index:5,
  resolve-context:6, triage:5` with zero tail `catch`, while installed copies
  show the boundary.
- Impact: fixed crash class re-ships on the next install; current installs are
  only protected until the next `ukit update`.
- Confidence: CONFIRMED

## BUG-C90-19
- Severity: low
- Location: `template_project/.claude/ukit/runtime/hook-telemetry.mjs:99-123`
- Trigger: two hook processes (parallel tool calls) where one appends while
  the other's `rotateIfNeeded` rewrites the session file — or a crash mid-rewrite.
- Trace: `rotateIfNeeded` → `readFileSync` → compute `keep` →
  `writeFileSync(filePath, …)` — plain truncate+write on the live file, no
  tmp+rename, no lock; a concurrent `appendFileSync` row can be lost between
  the read and the rewrite.
- Root cause: rotation rewrites the file in place without atomicity or
  locking, on the same hot file `appendTelemetryRow` appends to from every
  hook process.
- Evidence: `fs.writeFileSync` direct write at :119 vs the tmp+rename
  convention used throughout the rest of the runtime.
- Impact: occasional lost telemetry rows on busy sessions; advisory lane —
  data is telemetry, not user data.
- Confidence: CONFIRMED (mechanism); severity low (advisory data)

## BUG-C90-20
- Severity: medium
- Location: `src/index/gitHooks.js:29,58` (`installIndexRefreshHooks` /
  `removeIndexRefreshHooks`)
- Trigger: crash or kill mid-`fs.writeFile` on a hook file — or two ukit
  processes installing hooks concurrently.
- Trace: `readTextOrEmpty` → `removeManagedBlockFragments` →
  `fs.writeFile(hookPath, next)` — direct truncate+write on the live
  `post-commit` hook; a torn write leaves a syntactically broken hook → every
  subsequent `git commit` fails with a hook error.
- Root cause: hook file is rewritten in place without tmp+rename; no lock
  between the two mutation entry points.
- Evidence: plain `fs.writeFile` at :29 and :58 (the rest of the codebase
  consistently uses writeFileAtomic).
- Impact: a failed install can corrupt git's commit path for the repo; a git
  operation starts failing for reasons invisible in UKit output.
- Confidence: CONFIRMED (mechanism); trigger HIGH CONFIDENCE

---

## Rejected candidates (checked, not bugs)
- `src/core/observability/emit/lifecycle.js` intervals — unref'd, tracked,
  `stop()` detaches; clean.
- `template_project/.claude/ukit/runtime/hook-chain-runner.mjs` stdin staging
  — bounded (2 MiB / 2 s), truncated payloads marked and fail closed.
- `reset-compact-pressure.sh` — lock-wait timeout runs the RMW unlocked by
  *design* (documented escape hatch for a bricked gate); identical shape to
  fileOps' journaled-drop policy — flagged, assessed, rejected.
- `src/core/ompConfigMerge.js:49` unescaped key→RegExp — only caller passes
  the literal `'modelRoles'`; latent, not reachable.
- `useSession.js:170` third JSON.parse — inside try/catch.
- `useTranslation.js` module-level `objToTranslate` dedupe var — dead-code
  quirk (always empty → dedupe never skips); harmless duplicate overwrite of
  state keys, no behavior change.
- `bin/ukit` watchdog — ref'd timer cleared in finally; correct by design.
- `src/core/fileOps.js writeFileAtomic` — full transient-retry + EXDEV
  fallback + tmp entropy; clean.
- `src/core/uninstall.js` — symlinked-parent guard, allowlist, dry-run; clean.
- `provision-worktree.mjs`, `worktree-sweep.mjs` classify — all git probes
  carry timeouts; sweep classification is conservative (unknown → skip).
- `auto-allow-bash.sh` / `auto-prune-bash.sh` — same `usagePath` lock
  serializes both writers; fail-closed on lock/module failure.
- `sensitive-data-guard.mjs` — fully fail-closed (crash/timeout/scanner-
  unavailable all deny).
- `src/decision/lease.js`, `src/learning/selfImprove.js` outer lock,
  `mutateRecordStore` lock — clean.
- `mergeObjects` / `applyOverrides` — `__proto__` blocked by
  BLOCKED_MERGE_KEYS; tuned-overlay keys are whitelist-clamped via
  `sanitizeOverrides`.
- `hook-process.mjs` deadline/kill/hard-settle chain — streams destroyed on
  hard timeout; bounded.
- `record-execution.mjs` — advisory, all failure paths return code 0 with the
  announced-degrade message.

## Cross-cutting notes
- Two new drift classes between `src/` (source) and `template_project/`
  (shipped runtime): C90-06 (missing lock) and C90-07 (missing symlink
  defense) — the same pattern as C80's cache-utils asymmetry. A
  template-vs-source parity check belongs in release verification.
- C90-04 and C90-14 are both fail-open classes on the deny gates — worth
  reviewing together: literal-token matching and flat key scans are the two
  ways the gates currently trust raw command text.
- Installed `.claude/` mirrors carry fixes the template lacks (C90-18):
  direction-of-edit discipline matters — edit template, never installed copy.
