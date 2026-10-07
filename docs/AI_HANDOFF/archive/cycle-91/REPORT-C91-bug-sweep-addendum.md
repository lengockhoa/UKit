# REPORT-C91 — Bug Sweep Addendum (waves 2-3, continuation of C90)

Date: 2026-09-28 · Base: main · Method: scout agents on slices not covered by C90;
orchestrator verified headline findings inline; several findings reproduced live.
Scope: CLI commands, core runtime, hooks, index tooling, learning, decision plane.
~65 new confirmed bugs below. IDs: W2-* (wave 2), W3-* (wave 3).

## High severity

### W2-D01 — auto-allow-bash denylist checks raw token, not basename
- `template_project/.claude/hooks/auto-allow-bash.sh:104-122`
- Trigger: `/bin/rm -rf x`, `/usr/bin/sudo ls`, `./rm x`.
- Trace: first non-assignment token → BIN (89-97) → charset regex passes `/bin/rm` →
  denylist at :110 tests `$BIN` (raw) not `$BIN_BASENAME` → miss →
  `RULE="Bash(/bin/rm:*)"` appended to settings.local.json under lock.
- Impact: persistent wildcard auto-approval of path-qualified denied binaries for up to
  TTL days.
- Confidence: CONFIRMED (verified line 110; `$BIN_BASENAME` computed at 108 but only
  used for interpreter check at 114).

### W2-D02 — auto-allow-bash mints wildcard rules for wrappers
- `template_project/.claude/hooks/auto-allow-bash.sh:89-122`
- Trigger: `eval "rm -rf /"`, `nice rm -rf x`, `timeout 30 rm x`, `xargs rm`,
  `ssh host rm x`, `su -c 'rm x'`, `chroot /x rm y`, `docker exec c rm x`.
- Root cause: skip list only covers `time|command|env`; wrapper executables mint
  `Bash(eval:*)` etc. covering arbitrary denied operands.
- Confidence: CONFIRMED (simulated rule minting).

### W2-D03 — sensitive-data-guard quote-splice/substitution bypass
- `template_project/.claude/hooks/sensitive-data-guard.mjs:223-338`
- Trigger: `cat ".e"nv`, `cat .e''nv`, `echo $(cat .env)`, `for f in .env; do cat "$f"; done`.
- Root cause: scanBashShapes tokenizes on whitespace and strips only leading/trailing
  quotes (:317); no quote-splice emulation, no recursion into `$(…)`/loops.
- Evidence: live — `cat .env` → RC=2 blocked; `cat ".e"nv` → RC=0; `echo $(cat .env)` → RC=0.
- Confidence: CONFIRMED (reproduced).

### W2-D07 — handoff-model-guard human-override is self-authorizable
- `template_project/.claude/hooks/handoff-model-guard.sh:195-196,363`
- Trigger: gated lite-tier model writes `## Model-Tier Guard Override` +
  `OVERRIDE_APPROVED_BY: human` into its own PLAN/TASK file.
- Root cause: trust anchor is plain text inside files the gated model authors.
- Confidence: CONFIRMED.

### W3-UD1 — unic-decision body read has no deadline
- `template_project/.claude/ukit/index/unic-decision.mjs:598-611,756`;
  mirrored `src/decision/client.js:349,399`.
- Trace: abort timer cleared when `transport()` resolves headers → `res.text()` awaited
  with no signal/timer → stalled-body response hangs forever.
- Confidence: CONFIRMED (verified inline by parent).

### W3-SD1 — sidecar-decision prototype pollution crash
- `template_project/.claude/ukit/index/sidecar-decision.mjs:88,362,382,539,553`
- Trigger: `--decision toString`/`constructor`/`__proto__`/`hasOwnProperty`, or stdin
  `{"decision":"toString"}`.
- Trace: `SIDECAR_DECISIONS['toString']` truthy via Object.prototype → passes allowlist
  → `spec.decide(ctx)` throws → catch at :381-383 dereferences `spec.question.candidates[0]`
  → throws inside catch → violates never-throws contract → exit 1.
- Evidence: live — `echo '{}' | node sidecar-decision.mjs --decision toString` →
  "Cannot read properties of undefined (reading candidates)", exit 1.
- Confidence: CONFIRMED.

### W3-01 — worktree-sweep cannot remove prunable worktrees
- `template_project/.claude/ukit/index/worktree-sweep.mjs:152-154,181-189`
- Trigger: linked worktree dir deleted/moved out of band → `prunable` flag.
- Root cause: `git worktree remove` refuses non-existent trees (verified live: exit 128);
  prunable entries need `git worktree prune`.
- Impact: the tool's primary stale-cleanup case never succeeds; "safe" verdicts false.
- Confidence: CONFIRMED (reproduced).

### W3-02 — provision-worktree probes wrong index
- `template_project/.claude/ukit/index/provision-worktree.mjs:132-146,189-196`
- Root cause: `trackedClaudeFiles(mainRoot)` queries main index; copy destination is the
  worktree's index → untracked `.claude/` file in main overwrites git-tracked file in
  worktree when branches differ.
- Confidence: HIGH CONFIDENCE.

### W2-A01 — decision.js consumes next flag as value
- `src/cli/commands/decision.js:52-65` — `out.key = argv[++i]` unconditionally;
  `ukit decision --key --status` writes `UKIT_DECISION_API_KEY='--status'` into
  gatewayDecision.json → decision lane fails until manual repair. CONFIRMED (line 56-57).

## Medium severity

- **W2-C1** `src/core/update.js:11` — INSTALLED_MARKERS include `.claude`,`CLAUDE.md`,
  `AGENTS.md`,`.codex` → `ukit update` in any Claude Code repo silently runs full install
  (writes managed tree, overwrites CLAUDE.md/AGENTS.md). CONFIRMED.
- **W2-C2** `src/core/runInstallPipeline.js:336` + `metadata.js:46` — corrupt
  `install.json` → unguarded readJsonIfExists throws → install/diff/update hard-crash.
  CONFIRMED.
- **W2-C3** `unattendedDoctor.js:73`, `permissionDoctor.js:52,83` — corrupt
  config.json/settings.json → `ukit doctor` itself crashes. CONFIRMED.
- **W2-C4** `diffPlan.js:8-16,157-163` — unreadable file (EACCES/EIO) treated as absent →
  action `create` → atomic rename over live file with **no .bak** → data loss. CONFIRMED.
- **W2-C5** `uninstall.js:382` — legacy fallback maps file-shaped paths to
  `recursive:true` → `fs.rm` deletes user dirs at file-shaped paths. CONFIRMED.
- **W2-B1** `memory/store.js:531-543,501-529` — projects `<id>.json`/`<id>.archive.json`
  RMW chain has no `withFileLock` (all siblings migrated) → lost updates between
  `ukit memory learn`/`approve`. CONFIRMED.
- **W2-B2** `agentRuntime/eventStore.js:57-60` — `operationId` verbatim in `path.join`;
  plan node ids accept `../..` → arbitrary `.jsonl`/`.json` writes outside store +
  read-back of any `.jsonl`. HIGH CONFIDENCE.
- **W2-D04** `reset-compact-pressure.sh:89-141` — inline lock runs mutation unlocked on
  non-EEXIST error or >5s hold → torn sibling session pressure record. HIGH CONFIDENCE.
- **W2-D05** `reset-compact-pressure.sh:143-145` — direct stdin read with no staged
  input/byte cap → held pipe burns 8s deadline and skips the reset entirely.
  HIGH CONFIDENCE.
- **W2-D06** `session-episode.sh:98-146`, `verification-guard.sh:436-447` — sync fs/
  `spawnSync`/`execFileSync` inside deadline-armed blocks; event-loop parked so the
  timeout can never fire (~3s sync inside 3s budget, twice). HIGH CONFIDENCE.
- **W3-UD2** `unic-decision.mjs:700-710` — `deadlineMs` reused per-attempt, not
  cumulative → retry exceeds caller budget, killed mid-flight → silent fallback.
  CONFIRMED.
- **W3-AGG1/2** `review-panel-aggregate.mjs:106-112` — single CHANGES-REQUESTED never
  counts (requires ≥2); zero parseable blocks → `approved_minor` (no-data = pass).
  CONFIRMED.
- **W3-RV1** `review-verdict.mjs:151-153,364-394` — MAX_FINDINGS=24 truncation applied
  before deterministic verdict → critical at index ≥25 reports APPROVED. CONFIRMED.
- **W3-VC2** `verify-context.mjs:40-47,351-365` — `autonomyLevel` passed to
  `buildRequestKey` but absent from its params → cache key ignores autonomy →
  conservative run can receive free-run auto-run policy. CONFIRMED.
- **W3-VC1** `verify-context.mjs:26-27,695-709` — `--autonomy free-run` space-form leaks
  `free-run` into intent (missing from flagsWithValues). CONFIRMED (reproduced).
- **W3-TR1** `routeResolver.js:315` — dead inner `(^|\/)api\/` alternative → mid-path
  `api/` dirs never get `public-contract` floor. CONFIRMED (regex probed).
- **W3-TR2** `routeResolver.js:420-427` — fastPath counts `primaryTargets[0]` as local
  but shared-impact veto checks only `targetFile` → suppression advisory fires on
  package.json-class files. HIGH CONFIDENCE.
- **W3-TR3** `taskRouting.js:2455-2477` — every routed prompt JSON.parses whole
  `.cache/index` (~23MB) as a health probe → 100-400ms+ per prompt. CONFIRMED.
- **W3-skill** `src/skill/auditSkill.js:10-15` — `skillName` argv → `path.join`
  unsanitized → `yarn skill:audit init ../../x` escapes audit dir. CONFIRMED.
- **W3-QI1** `queryIndex.js:70` — corrupt `files.json` `{"filePath":null}` →
  `toLowerCase` TypeError → every `ukit index query` crashes (live repro). CONFIRMED.
- **W3-QI2** `importResolution.js:114,119` — non-string `edge.to`/`edge.from` →
  `trim()`/dirname TypeError (live repro). CONFIRMED.
- **W3-OB1** `observability-emit.mjs:150-155,252` — DENIED_PAYLOAD_FIELDS matched
  case-sensitively → `Prompt`/`Authorization` keys bypass denylist into observability
  JSONL. CONFIRMED.
- **W3-RR1** `resumable-run.mjs:401-406` — journal drain+rm under target lock while
  appends use journal lock → checkpoint appended between drain and rm silently deleted.
  CONFIRMED.
- **W3-RI1** `reinject-context.mjs:157-158,378-384` — `loadFreshRouteState` never
  compares `sessionId` → session A's compaction reinjects session B's route state.
  CONFIRMED.
- **W3-F2** `learning/tuning.js:176,200-206` — suggested computed from static baseline,
  not effective overlay value → after first apply, ratchet permanently dead. CONFIRMED.
- **W3-OB3** `observability-emit.mjs:662-679` — non-atomic `_state.json` `disabled:true`
  write; corrupt state → defaults (`disabled:false`) → size-cap gate reopens. CONFIRMED.
- **W3-LED1** `execution-ledger.mjs:1089-1103,2031-2039` — continuation sidecar unlocked
  RMW → concurrent continuations lose ticks. CONFIRMED.
- **W3-F3** `selfImprove.js:230` — `resolveApplyMode` sees only project config →
  user-level opt-out ignored. HIGH CONFIDENCE.
- **W3-F4** `codeProposals.js:97-102` — DENIED_TARGET_RES bypassed by `./`, `..`, case
  variants → protected lanes get AUTO proposals. HIGH CONFIDENCE.
- **W3-03** `reset-auto-permissions.mjs:32,46-61` — corrupt/JSONC settings.local.json →
  `{}` → unconditional unlocked non-atomic write wipes allow list; races auto-allow
  hook. CONFIRMED.
- **W3-06** `worktree-sweep.mjs:96-99` — main-worktree exclusion positional (`shift()`)
  not cwd-identity → sweep from a linked worktree can delete its own cwd then crash.
  HIGH CONFIDENCE.
- **W3-04** `stale-spec-check.mjs:169-198` — `replace_all:true` never read → multi-match
  `ambiguous-spec` hard-blocks legitimate replace-all edits. HIGH CONFIDENCE.
- **W2-A02** `doctor.js:498-525` — `split('\n').length` off-by-one → POSIX 600-line
  WORKLOG fails doctor (exit 1). CONFIRMED.
- **W2-A03** `telemetry.js:499` — export-run operationId unvalidated → `../..` reads
  arbitrary `*.jsonl` into support bundle. HIGH CONFIDENCE.

## Low severity

- W2-A04 `vm.js:237`, `telemetry.js:457` — bare subcommand prints usage, exits 0.
- W2-C6 `diffPlan.js:209-216` — lstat catch treats all errors as ENOENT → `wx` create on
  EACCES-existing target → mid-install crash.
- W2-C7 `taskProgressGuard.js:190-194` — future timestamp → negative age → staleness
  never fires.
- W2-C8 `applyPlan.js:206-208` — chmod after atomic write outside error tolerance →
  install aborts post-partial-write.
- W2-B3 `eventStore.js:652-658` — resolveRunArtifact reads whole file before size check.
- W2-B4 `observability/support/import.js:~365` — file-mode bundle read has no size cap.
- W3-UD3 `unic-decision.mjs:699,723-738` — fingerprint computed before checkpoint-swap
  re-encode → receipt hash misidentifies sent request.
- W3-UD4 `unic-decision.mjs:537-543` — multi-frame SSE `join+parse` → `malformed-response`
  if endpoint ever emits chunked SSE.
- W3-UD5 `unic-decision.mjs:821` — unconsumed res body keeps keep-alive socket → ~4s
  extra CLI exit latency.
- W3-UD6 `unic-decision.mjs:851-858` + `review-verdict.mjs:467-475` +
  `sidecar-decision.mjs:464-472` — unbounded stdin accumulation (same class, 3 files).
- W3-UG1 `unic-gateway.mjs:107-121` — `includes('unicjsc.com')` substring host check →
  false-positive unicMode on `unicjsc.com.evil.example`.
- W3-UG2 `unic-gateway.mjs:190-194` — outer catch sets `aliasAvailable:false`,
  contradicting the "silence must not deny the vision lane" contract.
- W3-QI3 `queryIndex.js:662-705` — `escapeJsonString` misses `\n`/control chars → stale
  cache survives index rebuild for exotic roots.
- W3-QI4 installed `query-index.mjs:175-189` — unknown-flag values join the query string;
  `--root --limit` resolves rootDir='--limit'.
- W3-VC3 `verify-context.mjs:688-693` — `readFlagValue` accepts next flag as value.
- W3-PB1 `playbook-registry.mjs:377-385` — CRLF frontmatter fence rejected → playbook
  silently unregistered.
- W3-PB2 `playbook-registry.mjs:81-90` — sync `readdirSync` inside hook-path resolver.
- W3-AGG3 `review-panel-aggregate.mjs:48-55` — fixed-indent regexes drop findings on
  non-canonical formatting → hasCritical false.
- W3-RV2 `review-verdict.mjs:261-268` — `verdictStatus` reset without `verdict` →
  inconsistent emitted pair.
- W3-W3-05 `task-budget-validator.mjs:43-51` — `yarn test` (whole suite) estimated 0 min.
- W3-F1 `codeProposals.js:31,159-162,308-311` — SIGNATURE_FIELD_RE charset mismatch →
  dedupe miss → duplicate AUTO files unbounded.
- W3-F5 `selfImprove.js:168-172` — future `lastRunAt` → self-improve skipped forever.
- W3-F6 `memory/store.js:717-718` — `patternCandidates` never pruned → unbounded growth.
- W3-F7 `selfImprove.js:70-79` — swallowed writeJsonAtomic failure → stamp never updated
  → full pass re-runs every SessionEnd.
- W3-OB2 `observability-emit.mjs:475,483,854,879-883` — `configInvalidReported` recreated
  per emit → CONFIG_INVALID drop counts inflated per record.

## Coverage note
Wave-3 sub-audits of `route-task.mjs` (~5700 lines), `buildIndex.mjs`,
`resolve-context.mjs`, `cross-check-matrix.mjs`, plus `src/context/`, `src/bug/`,
`bin/ukit`, `src/cli/{index,adapters,deadline}.js` died on model rate limit — those
files remain unaudited and are candidates for a future sweep.
