# C92 audit — group H (compact / experiments / learning / manifest / render / diagnostics)

Read-only bug audit. Scope: `src/core/compact/{contextBudget,threshold,index}.js`,
`src/core/experiments/{deliberation,dynamicWorkflow}.js`,
`src/learning/{patternProposals,codeProposals,tunedOverlay,selfImprove,tuning}.js`,
`src/manifest/{loadManifest,selectItems,validateManifest}.js`,
`src/render/{buildVariables,instructionRenderer,renderTemplate}.js`,
`src/diagnostics/{laneStats,routeOutcomes,failurePatterns,ledgerFiles,classifyHang,feedbackEvents,skillAccuracy}.js`,
`src/skill/auditSkill.js`.

Deduped against `REPORT-C90-bug-sweep.md`, `REPORT-C91-bug-sweep-addendum.md`,
`TASK-C91-005`, `TASK-C91-009`, `TASK-C91-025`. Nothing already claimed there is
repeated below.

Harnesses live in `/tmp/c92h/` (`t1.mjs`..`t5.mjs`). All pasted output is real.

---

### C92-H-01 — explicit `compact.tokenThreshold` is never clamped to the negotiated cap, so both compact advisories sit ABOVE the hard cap on every default install

- **Severity**: critical
- **Location**: `src/core/compact/threshold.js:465,469-477`
- **Trigger**: any install that uses the shipped `.ukit/storage/config.json`
  (`compact.tokenThreshold: 150000`, `hardCapTokens: 500000`) on a project where
  `context-capacity` has negotiated a verified Claude model. That is the default
  state of every install.
- **Execution trace**:
  `context-capacity.mjs` publishes the capacity record → `buildCompactThresholds`
  (`:460`) → `readNegotiatedCapacity` (`:450`) → `resolveContextCapTokens` returns
  `capTokens = capacityTokens * CAPACITY_TO_CAP_RATIO (0.5)` → `hardCapTokens =
  min(shippedHardCap, negotiated.capTokens)` collapses 500 000 → 100 000, but
  `softThreshold` takes the **explicit** branch at `:474` and stays at 150 000, and
  `hardThreshold = round(soft * 1.6)` = 240 000. `resolveCompactPhase` compares the
  estimate against those two numbers only, so it still answers `monitor` at
  100 000 tokens. Meanwhile
  `template_project/.claude/hooks/context-hardcap-gate.sh:291,409,423` compares
  `state.estimatedTotalTokens >= thresholds.hardCapTokens` and hard-blocks
  `Edit`/`Write`/`Bash` from 100 000 on.
- **Root cause**: the explicit-operator branch at `:474-476` honours
  `compact.tokenThreshold` verbatim instead of also clamping it under the
  negotiated `hardCapTokens`, and the shipped config always sets that key, so the
  protective derived branch is dead code on every default install.
- **Evidence**:

```js
465	  const explicitSoftThreshold = finiteNumber(config?.compact?.tokenThreshold, 0);
...
469	  const hardCapTokens = negotiated
470	    ? Math.max(1, Math.min(shippedHardCap, negotiated.capTokens))
471	    : shippedHardCap;
472	  // An explicit operator tokenThreshold is honored as-is; otherwise the advisory phase is
473	  // derived from the negotiating cap so it can never sit above the cap it precedes.
474	  const softThreshold = explicitSoftThreshold > 0
475	    ? Math.max(1, explicitSoftThreshold)
476	    : Math.max(1, Math.round(hardCapTokens * SOFT_TO_CAP_RATIO));
477	  const hardThreshold = Math.max(softThreshold + 1, Math.round(softThreshold * 1.6));
```

  The runtime twin `template_project/.claude/ukit/runtime/compact-threshold.mjs:500-506`
  carries the same code plus a comment naming exactly this failure — "a soft phase
  can never sit above the cap (150k of advisory over a negotiated 100k cap would
  simply never fire)" — which is the state the shipped config produces.

  `/tmp/c92h/t1.mjs` (shipped `compact` block + a capacity record for
  `claude-sonnet-4-5-20250929`):

```
thresholds  = {"softThreshold":150000,"hardThreshold":240000,"baselineTokens":18000,"hardCapTokens":100000,"capacitySource":"model","capacityTokens":200000}
soft > cap?  150000 > 100000 => true
hard > cap?  240000 > 100000 => true
est=99000 atOrOverCap=false phase= monitor
est=100000 atOrOverCap=true phase= monitor
est=149999 atOrOverCap=true phase= monitor
```

- **Impact**: the entire soft/hard compaction advisory is unreachable on a default
  install. The session crosses the absolute ceiling while UKit still reports
  `monitor`, so the first signal the user gets is `context-hardcap-gate.sh`
  refusing every `Edit`/`Write`/`Bash` — the gate's own message ("those were
  apparently not followed") blames advisories that were never emitted. The session
  is unrecoverable without a manual compact, and 50 000 tokens of work happen past
  the point where compaction should have been advised.
- **Confidence**: CONFIRMED

---

### C92-H-02 — a persisted pressure record pins soft/hard thresholds above a later negotiated cap forever

- **Severity**: high
- **Location**: `src/core/compact/threshold.js:671-677`
- **Trigger**: a project whose `compact` config has **no** explicit
  `tokenThreshold` (the branch C92-H-01 says is safe) and whose pressure record was
  written before the capacity record existed — i.e. any project installed before
  H22 capacity negotiation landed, or any session that ran once before the model
  was verified.
- **Execution trace**:
  `buildCompactPressureState` (`:666`) → `buildCompactThresholds` correctly derives
  `soft = 30 000` from the negotiated 100 000 cap → the block at `:671` sees no
  explicit `config.compact.tokenThreshold` and a non-zero `rawState.softThreshold`,
  so it **overwrites** the freshly derived values with the stale persisted ones →
  `resolveCompactPhase(estimatedTotalTokens, thresholds, rawState)` at `:717` is
  handed the stale pair.
- **Root cause**: the stickiness branch restores persisted thresholds without
  re-clamping them against the `hardCapTokens` that `buildCompactThresholds` just
  negotiated.
- **Evidence**:

```js
671	  if (!finiteNumber(config?.compact?.tokenThreshold, 0) && rawSoftThreshold > 0) {
672	    thresholds.softThreshold = rawSoftThreshold;
673	    thresholds.hardThreshold = rawHardThreshold > rawSoftThreshold
674	      ? rawHardThreshold
675	      : Math.max(rawSoftThreshold + 1, Math.round(rawSoftThreshold * 1.6));
676	    thresholds.baselineTokens = Math.max(120, Math.min(18_000, Math.round(thresholds.softThreshold * 0.18)));
677	  }
```

  `/tmp/c92h/t2.mjs` — identical estimate, one stale record vs. one fresh record:

```
derived now = {"softThreshold":30000,"hardThreshold":48000,"baselineTokens":5400,"hardCapTokens":100000,"capacitySource":"model","capacityTokens":200000}
state soft/hard = 150000 240000 phase@est 117000 = monitor
fresh soft/hard = 30000 48000 phase = hard
```

- **Impact**: at 117 000 estimated tokens the stale-record session reports
  `monitor` where a fresh session reports `hard` — and 117 000 is already past the
  100 000 `hardCapTokens` that `context-hardcap-gate.sh` enforces. The record is
  rewritten on every prompt, so the stale pair is re-persisted and never self-heals;
  the only recovery is deleting the pressure record.
- **Confidence**: CONFIRMED

---

### C92-H-03 — `compactContextBlock` silently drops forced anchors past `hardTokenCap` and still labels the result `forced-anchors`

- **Severity**: high
- **Location**: `src/core/compact/index.js:93-105` (mode set without
  re-validation) and `src/core/compact/index.js:193-200` (silent drop)
- **Trigger**: hard-phase threshold compaction where the six anchor lines exceed
  `hardTokenCap = 380` tokens (~1520 chars). `previousLine` and `outputLine` are
  built from free-form session text
  (`template_project/.claude/hooks/skill-router.sh:1344-1360`
  `buildPreviousContextSnippet` concatenates 2 decisions + 2 activeRules with no
  length cap; `:2818-2832` `compactPreviousContext` caps line count, not length),
  so two verbose entries alone reach that budget.
- **Execution trace**:
  `threshold.js:940` `resolveThresholdCompactBudget({phase:'hard'})` → `:582-586`
  returns `{maxTokens: 190, maxLines: 8}` → `threshold.js:1017-1029` calls
  `compactContextBlock` with 6 anchors (`thresholdLine`, `routeLine`,
  `previousLine`, `outputLine`, `memoryBridgeLine`, `askBeforeDropLine`) and
  `maxAnchors: 6` → the `anchor-first` attempt at `:76-91` still misses anchors →
  the final branch at `:93-103` re-runs `buildCompactedContextLines` over
  header+anchors only and assigns `validationMode = 'forced-anchors'` **without**
  calling `findMissingAnchors` on the result → inside
  `buildCompactedContextLines`, `hardTokenCap = Math.max(190, ceil(380)) = 380`
  (`:164`); once `usedTokens` reaches it, `hardTokenCap - usedTokens <= 0` makes
  `truncateToTokenBudget` return an empty string and `:198-200` `break`s out of the
  loop, dropping every remaining anchor.
- **Root cause**: the forced-anchor path treats "I asked for all anchors" as
  "all anchors are present" — it neither re-validates nor reports the shortfall,
  while the line-selection loop silently terminates on a forced line it cannot fit.
- **Evidence**:

```js
 92	    } else {
 93	      text = buildCompactedContextLines(
 94	        header
 95	          ? [header, ...normalizedAnchorLines]
 96	          : [...normalizedAnchorLines],
...
103	      ).join('\n').trim();
104	      validationMode = 'forced-anchors';
105	    }
```

```js
186	    // Forced lines (header + anchors) are guaranteed placement: they bypass the
187	    // line cap — dropping a forced anchor would silently break the anchor
188	    // contract this function exists to enforce.
...
193	    const selectedLine = forceLine && (usedTokens + tokens) > hardTokenCap
194	      ? truncateToTokenBudget(compressed, hardTokenCap - usedTokens)
195	      : compressed;
196	    const selectedTokens = estimateTokenCount(selectedLine);
197	
198	    if (!selectedLine) {
199	      break;
200	    }
```

  `/tmp/c92h/t3.mjs` — the real hard-phase budget (190 tokens / 8 lines) and the
  real six-anchor caller shape:

```
validationMode = forced-anchors lines = 5
anchors present: 4 / 6
  DROPPED -> - Memory bridge: word0 word1 word2 word3 word4 word5 word6 w
  DROPPED -> - Ask-before-drop: if older decisions, rules, or unresolved 
askBeforeDrop present? false
```

- **Impact**: the last anchors in the list are exactly the guardrails — the memory
  bridge and `askBeforeDropLine` ("confirm with the user before removing them").
  Under hard pressure the block drops the instruction that tells the model to ask
  before discarding decisions and unresolved failures, while reporting
  `validationMode: 'forced-anchors'`, so every downstream consumer and test reads
  the output as anchor-complete. This is the over-compaction failure
  `PROJECT_IMPORTANT.md §2.1` ranks above token savings, and it fails silently.
- **Confidence**: CONFIRMED for the mechanism (harness above). The real-world
  trigger is rated HIGH rather than CONFIRMED: this repo's live
  `skill-router-state.json` currently carries a short `previousContext`, so ~1520
  chars of anchors is reachable but not currently present on disk here.

---

### C92-H-04 — one unreadable/corrupt `history.json` makes `skill:audit record` overwrite the entire audit history with a single entry

- **Severity**: high
- **Location**: `src/skill/auditSkill.js:57,66-67` and `:90-101`
- **Trigger**: `yarn skill:audit record <skill> < entry.json`
  (`package.json:58` → `scripts/skill/audit-skill.mjs:45`) when
  `docs/skill-audits/<skill>/history.json` cannot be parsed — a hand edit with a
  trailing comma, a tail truncated by a process killed mid-write (the write at
  `:67` is a plain non-atomic `fs.writeFile`, not tmp+rename), a top-level object
  instead of an array, or any read error such as `EACCES`.
- **Execution trace**:
  `recordAuditEntry` (`:45`) → `readHistory` (`:90`) → `fs.readFile(...).catch(() => null)`
  swallows every read error and the `try/JSON.parse` swallows every parse error,
  both returning `[]` → `history.push(record)` (`:66`) on that empty array →
  `fs.writeFile(historyPath, JSON.stringify(history))` (`:67`) replaces the whole
  file with `[record]`.
- **Root cause**: the failure-tolerant reader returns an empty array that is
  indistinguishable from "no history yet", and the writer then persists it as the
  complete history.
- **Evidence**:

```js
 56	  const historyPath = getHistoryPath(rootDir, skillName);
 57	  const history = await readHistory(historyPath);
...
 66	  history.push(record);
 67	  await fs.writeFile(historyPath, `${JSON.stringify(history, null, 2)}\n`, 'utf8');
```

```js
 90	async function readHistory(historyPath) {
 91	  const raw = await fs.readFile(historyPath, 'utf8').catch(() => null);
 92	  if (!raw) {
 93	    return [];
 94	  }
 95	  try {
 96	    const parsed = JSON.parse(raw);
 97	    return Array.isArray(parsed) ? parsed : [];
 98	  } catch {
 99	    return [];
100	  }
101	}
```

  `/tmp/c92h/t4.mjs` — 12 recorded audit cycles, a truncated tail, one `record`
  call:

```
before  entryCount = 12
before  openRationalizations = 12
corrupt readHistory entryCount = 0
after   entryCount = 1 [{"date":"2026-09-28","phase":"RED","complianceRate":null,"rationalizationsFound":[]}]
12 prior cycles recoverable from disk? false
```

- **Impact**: irreversible data loss of the skill-audit trail — every RED/GREEN
  cycle, every compliance rate, and every open rationalization is replaced by one
  fresh row, with no error, no backup, and no warning. `statusSkillAudit` then
  reports `entryCount: 1` and zero open rationalizations, so the loss reads as a
  clean slate. The same non-atomic full-file rewrite also loses a concurrent
  writer's entry (the tmp+rename discipline used everywhere else in
  `src/learning/` and `src/diagnostics/` is absent here).
- **Confidence**: CONFIRMED

---

### C92-H-05 — `route-audit.segments.jsonl` grows without any rotation and is fully read + parsed on every metrics call and every self-improve pass

- **Severity**: medium
- **Location**: `src/diagnostics/routeOutcomes.js:56-73,93` and
  `src/diagnostics/skillAccuracy.js:68-85,133`
- **Trigger**: normal use. The sidecar is append-only with no cap anywhere:
  `template_project/.claude/hooks/skill-router.sh` `spillEvictedEntries` (and its
  twin in `template_project/.claude/ukit/index/route-task.mjs:5675-5681`) appends
  every row evicted past the 40-entry ring and never prunes. The live file in this
  repo is already 579 217 bytes / 452 rows (~1.3 KB per row).
- **Execution trace**:
  Claude `SessionEnd` / omp `session_stop` / `route-task.mjs` →
  `self-improve-trigger.mjs` → `runSelfImprove` → `selfImprove.js:183`
  `collectSkillAccuracy` → `skillAccuracy.js:133` `readJsonLines(SEGMENTS_REL)` →
  `fs.readFile` of the whole file, `raw.split('\n')`, `JSON.parse` per line, all
  rows retained in `segmentEntries` + `auditByKey` + `dedupedEntries`. The same
  uncapped read runs in `routeOutcomes.js:93` via `ukit metrics`
  (`src/cli/commands/metrics.js:270-272`).
- **Root cause**: both readers slurp an append-only, unrotated sidecar in full
  while every other counterpart in the same code path is bounded
  (`listLedgerFiles(dir, 500)`, the 40-entry audit ring, and
  `src/core/codeintel/retriever.js:273-307`'s `RETRIEVER_LANES_MAX_BYTES = 256 KiB`
  self-truncating cap on the sibling `retriever-lanes.jsonl`).
- **Evidence**:

```js
 56	async function readJsonLines(filePath) {
 57	  const rows = [];
 58	  try {
 59	    const raw = await fs.readFile(filePath, 'utf8');
 60	    for (const line of raw.split('\n')) {
```

  `/tmp/c92h/t5.mjs` — live file, then the same rows replayed to ~40× today's
  volume (roughly a year at the current rate), with a 200-ledger cache:

```
LIVE segments file: 579217 bytes, 452 rows — no rotation writer exists
grown segments file: 23168680 bytes, 18080 rows
collectRouteOutcomes  ms = 131 auditRowsScanned = 18080 error = none
collectSkillAccuracy  ms = 111 auditRowsScanned = 18080 error = none
peak rss MB = 305
```

- **Impact**: unbounded and monotonically growing disk, wall time, and memory in a
  pass that fires on every session end. At 23 MB of sidecar the pair of collectors
  costs ~240 ms and drives RSS to ~305 MB in a background process the user never
  sees; nothing in the codebase ever shrinks the file, so the cost only rises.
  `routeOutcomes.js:142` compounds it with an in-loop `ledgers.find(...)` — O(rows ×
  ledgers) where the sibling `skillAccuracy.js:153-161` already uses a
  `ledgerByKey` Map.
- **Confidence**: CONFIRMED

---

## Dropped

Candidates examined and rejected, with the reason:

- **`selectItems.js:25-61` auto-includes a deselected adapter item via `requires`.**
  Dropped — not reachable. Parsed all 177 items of `manifests/platform.full.yaml`:
  no item's `requires` names any member of `OPTIONAL_ADAPTER_ITEM_IDS`, and every
  `requires` edge points at a dep whose `packs` is a subset of the dependent's (or
  `core`), so pack filtering cannot strand one either. The one
  `enabledByDefault: false` edge (`docx-ooxml-link` requires `docx-skill`) is
  unreachable because `docx-ooxml-link` is itself `enabledByDefault: false` and so
  is never in `selected`.

- **`dynamicWorkflow.js:390-442` — `noProgress` is never reset after a completion,
  so the documented "consecutive" `noProgressCap: 3` trips across unrelated tasks.**
  Dropped — not reachable in an actual execution path. `runProgram` has zero
  production callers; the only references are its own file and
  `tests/core/experimentsDynamicWorkflow.test.js`. The module header itself says
  "Not wired into route-task". Worth fixing before it is wired, but it is not a
  live bug.

- **`contextBudget.js:44-46` validates `tokenThreshold` with bare
  `Number.isFinite` (no `positiveInteger`), unlike `hardCapTokens` at `:47`.**
  Dropped — `deriveCompactBudget` is only ever fed by `loadShippedCompactBudget`,
  which reads the in-package `template_project/ukit/storage/config.json`. No
  user-controlled input reaches it, so a negative or fractional threshold is not
  reachable.

- **`feedbackEvents.js:156` — `writeOkKeys.has(entry.requestKey)` is always false
  for an unkeyed audit row, so such rows always count as `repeat-stall` and inflate
  the `MIN_REPEAT_STALLS = 10` gate that lowers
  `orchestration.escalation.debugLoopThreshold` in `tuned.json`.**
  Dropped — evidence too thin. All 40 rows in this repo's live `route-audit.json`
  carry a `requestKey` (and 0 have `repeatCount >= 2`). The only support for
  unkeyed rows existing is a code comment in `skillAccuracy.js:140` ("Unkeyed rows
  keep today's pass-through semantics"), which is not runtime evidence.

- **`laneStats.js:73` — `if (events.length >= maxEvents) break;` keeps the OLDEST
  `maxEvents` lines, so tuning would learn from a frozen window.**
  Dropped — not reachable. The sole writer
  (`src/core/codeintel/retriever.js:273-307`) self-truncates
  `retriever-lanes.jsonl` past `RETRIEVER_LANES_MAX_BYTES = 256 KiB`. At the
  observed ~3 KB per event that cap fires at roughly 85 lines, so the
  `maxEvents = 2000` break never binds and the window is never stale.

- **`routeOutcomes.js:69-71` / `skillAccuracy.js:81-83` swallow all sidecar read
  errors and report a healthy zeroed result.**
  Dropped as a separate finding — the only distinguishable failure is a missing
  file, which is the legitimate empty case, and both collectors already surface a
  top-level `error` field for anything that throws. Folded the real, measurable
  part of this read into C92-H-05.

- **`tunedOverlay.js:53-66` returns `null` for a corrupt `tuned.json`, so
  `applyTuning` (`selfImprove.js:92-93`) starts from an empty document and drops
  every learned override plus every cooldown stamp.**
  Dropped — the writer at `:68-80` is tmp+rename, so external corruption is the
  only path, and the concurrent-write/tmp-entropy angle on `tunedOverlay.js:70` is
  already claimed by C90-15.

- **`tuning.js:96-130` ratchets a lane weight one step per 24 h cooldown until it
  hits the `clampTunable` bound.**
  Dropped — already claimed as W3-F2 (`REPORT-C91-bug-sweep-addendum.md:145-146`),
  and that bug is in fact what prevents the ratchet: `computeTuningSuggestions`
  reads `config.json` without the overlay, so `suggested` never moves off the
  baseline and `applyTuning:101` short-circuits on the second pass.

- **`validateManifest.js` / `loadManifest.js`.** No bug found. `containsPathTraversal`
  (`:15-20`) handles bare `..`, `../`, and embedded `/../` on both separators;
  absolute paths are rejected for both `sourceTemplate` and `targetPath`; and
  `loadManifest` is only ever called on `paths.js:7`'s in-package
  `manifests/platform.full.yaml` (`runInstallPipeline.js:352`,
  `doctor.js:484`) — there is no user-supplied manifest path.

- **`renderTemplate.js:25-44` — an unknown `{{token}}` is emitted verbatim into
  shipped instruction files.**
  Dropped — that is the documented FR-017(d) behaviour, `renderOutput:151-160`
  warns on it, and every token used by `template_project/CLAUDE.md` is supplied by
  `buildVariables.js`. `flattenObject` uses `Object.create(null)` plus `token in`,
  so prototype pollution is not reachable either.

- **`instructionRenderer.js:144` — a layout output with no `banner` emits the
  string `undefined` into the target, and nothing validates `layout.yaml`.**
  Dropped as theoretical: it needs a maintainer to ship a malformed
  `template_project/instructions/layout.yaml`, and `checkRenderedInstructions`
  would flag the drift.

- **`instructionRenderer.js:41-99` — an unclosed fence makes `parseSections`
  swallow every later `## ` boundary.**
  Dropped — not a silent corruption. Bodies are raw slices to the next boundary, so
  a swallowed heading stays verbatim inside the previous section and `*` expansion
  reproduces the source bytes exactly; a heading that `layout.yaml` names
  explicitly throws loudly at `:136-140`.

- **`classifyHang.js`, `ledgerFiles.js`, `patternProposals.js`,
  `deliberation.js`, `buildVariables.js`.** No reachable bug found.
  `classifyHang` is pure and its evaluators all require explicit positive evidence;
  `listLedgerFiles` handles the omitted-`limit` NaN case at `:46-48`; nothing in
  the other three produced a trace ending in a real failure.
