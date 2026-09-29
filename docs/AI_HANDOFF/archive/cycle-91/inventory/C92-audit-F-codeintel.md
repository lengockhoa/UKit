# C92 audit — group F (codeintel retrieval/graph lane)

Scope: `src/core/codeintel/` (retriever, router, invalidation, freshness, graph, impact,
cochange, analogy, compiler, manifest, packet, providers, semanticProvider,
vectorProvider, summaries, diagnostics).

Deduped against `docs/AI_HANDOFF/REPORT-C90-bug-sweep.md` and
`REPORT-C91-bug-sweep-addendum.md`: neither report touches `src/core/codeintel/`
(C90's only freshness hit is `.claude/ukit/runtime/memory-freshness.mjs` +
`src/core/memory/memoryFreshness.js` — a different lane). 0 findings deduped.

Production entry point for this lane: `src/cli/commands/code.js` →
`compileContext` → `guardLevel` / `retrieve` / `impactSet` / `readDirty` /
`runDiagnostics` / `findAnalogies` / `summarizeFile`.

All harnesses live in `/tmp/c92f/`; output below is real, unedited.

---

### C92-F-01 — non-git overlay hash stops at 2000 files; every edit past the cap is invisible and the guard reports fresh
- Severity: high
- Location: `src/core/codeintel/freshness.js:9` (`NON_GIT_MANIFEST_CAP = 2000`), `:134`
- Trigger: a non-git project (or any repo where the `git status` spawn fails/exceeds
  `GIT_TIMEOUT_MS = 3000`) whose `files.json` holds more than 2000 entries. Edit any file
  whose position in `files.json` is ≥ 2000.
- Execution trace: `ukit code <any>` → `compileContext` (`compiler.js:151`) →
  `guardLevel` → `computeIdentity` → `computeOverlayEntries`; `headSha === 'nogit'`
  (or `runGit` returned null) so it falls to `overlayEntriesManifest` →
  `items.slice(0, NON_GIT_MANIFEST_CAP)` (`freshness.js:134`) drops every file past
  index 1999 from `manifestPaths` → those paths never reach `statEntry` → `hashEntries`
  ignores them → `identity` is unchanged → `guardLevel` returns `stale: false`,
  `recommendedLevel: 'L0'` → no refresh is suggested and `retrieve` serves the
  pre-edit index.
- Root cause: the overlay hash is computed over a truncated slice of the manifest, so
  files past the cap contribute nothing to repo identity and can never invalidate it.
- Evidence:
```
freshness.js:134   for (const item of items.slice(0, NON_GIT_MANIFEST_CAP)) {
```
  `/tmp/c92f/h1.mjs` against a 2100-file non-git scratch repo:
```
repo files indexed: 2100 NO git repo -> /var/folders/.../c92f-cap-UGYusV
headSha: nogit | overlayEntries counted: 2000
baseline stale: false level: L0
after editing file #100  -> stale: true level: L1
re-snapshot stale: false
after editing file #2050 -> stale: false level: L0    <== EXPECTED stale:true
```
- Impact: on any non-git project over 2000 indexed files, roughly the tail of the tree is
  permanently outside freshness. Stale anchors, stale excerpts and stale symbol lines are
  served as current with `stale: false`, and the index-first loop has no signal that a
  refresh is needed. The dirty-set escape hatch (`freshness.js:159-164`) only covers this
  if something wrote `dirty.json` — nothing in production does (see C92-F-05).
- Confidence: CONFIRMED

---

### C92-F-02 — compileContext clamps the reported repair level to L0, so a stale packet advertises "repair level L0"
- Severity: high
- Location: `src/core/codeintel/compiler.js:151`, `:165`, `:172`; `freshness.js:271-275`, `:296`
- Trigger: any staleness at all, most visibly a `configHash` drift (config edit or
  `INDEX_SCHEMA_VERSION` bump) which `repairLevel` classifies as `L4` — a full rebuild.
- Execution trace: `ukit code context "<task>"` → `compileContext` →
  `guardLevel(rootDir, { maxLevel: 'L0' })` (`compiler.js:151`) → `guardLevel` computes
  `repairLevel(snapshot, identity)` = `'L4'` then runs it through
  `clampLevel('L4', 'L0')` (`freshness.js:296`), whose cap logic
  (`levelIndex(level) > cap ? maxLevel : level`) rewrites it to `'L0'` →
  `packet.freshness.level = 'L0'` with `stale: true` and
  `packet.next_actions` prints `repair level L0`.
- Root cause: `maxLevel` is used by the caller to mean "this call performs no repair" but
  `clampLevel` interprets it as a ceiling on the *reported* repair level, so the severity
  of the staleness is overwritten with the one value that means "nothing to do".
- Evidence:
```
freshness.js:271  function clampLevel(level, maxLevel) {
freshness.js:272    const cap = levelIndex(maxLevel);
freshness.js:274    return levelIndex(level) > cap ? maxLevel : level;

compiler.js:151    guard = await guardLevel(rootDir, { maxLevel: 'L0' });
compiler.js:172    packet.next_actions.push(`ukit index refresh — snapshot stale (repair level ${guard?.recommendedLevel ?? 'L2'})`);
```
  `/tmp/c92f/h2.mjs` (same repo, same staleness, two `maxLevel` values):
```
guardLevel(maxLevel L4): stale=true recommendedLevel=L4
guardLevel(maxLevel L0): stale=true recommendedLevel=L0   <-- what compiler.js:151 uses
packet.freshness = {"level":"L0",...,"stale":true}
packet.next_actions = ["ukit index refresh — snapshot stale (repair level L0)"]
```
- Impact: the packet's freshness block is self-contradictory (`level: 'L0'` = fresh,
  `stale: true`) and the one user/agent-facing instruction is wrong: it names L0 for a
  case that needs a full L4 rebuild. `indexTools.js:274` gets this right with
  `maxLevel: 'L4'`, so the correct level is reachable — the compiler path throws it away.
  The `?? 'L2'` fallback on line 172 is dead: `recommendedLevel` is always a string here.
- Confidence: CONFIRMED

---

### C92-F-03 — compiler `readExcerpt` has no path-containment guard; out-of-tree file contents land in the packet
- Severity: high
- Location: `src/core/codeintel/compiler.js:91-99` (compare `summaries.js:19-28`)
- Trigger: any evidence/anchor path containing `../` reaching the read lane — reachable
  whenever the retriever's path gate is down (see C92-F-04), i.e. `files.json` is
  missing/schema-mismatched while `symbols.json` is current. `ukit code context "<q>"`
  with routed depth ≥ 2, or any `--read`/`opts.read` call.
- Execution trace: `compileContext` → `retrieve` → `symbolLane` accepts
  `sym.filePath = '../OUTSIDE_SECRET.txt'` because `fileSet.size === 0`
  (`retriever.js:126`) → anchor + evidence carry that path → `compiler.js:320`
  `readExcerpt(rootDir, item.path)` → `path.join(rootDir, '../OUTSIDE_SECRET.txt')`
  resolves above the project root → `fs.readFile` succeeds → contents attached as
  `evidence[].excerpt` and printed by `packetToText`/`--json`.
- Root cause: `readExcerpt` joins an untrusted relative path onto the project root with no
  containment check, while the sibling summary lane in the same feature uses the guarded
  `resolveProjectRelativePath`.
- Evidence: the divergence, same lane, same wave —
```
compiler.js:93     const content = await fs.readFile(path.join(rootDir, relPath), 'utf8');

summaries.js:21    const abs = resolveProjectRelativePath(rootDir, relPath);
summaries.js:22    if (!abs) return null;
```
  (`fileOps.js:77-100` `resolveProjectRelativePath` rejects absolute paths and anything
  whose `path.relative` starts with `..`.)
  `/tmp/c92f/h4.mjs` — secret file placed one level above the scratch project root:
```
retriever anchors  : [{"path":"../OUTSIDE_SECRET.txt","symbol":"gadget","line":1}]
summaries.js guard : null  <-- refuses (resolveProjectRelativePath)
compiler evidence excerpt: "TOP-SECRET-CONTENT-LINE-1\nline2\n"  <-- readExcerpt has NO guard
```
- Impact: file contents from outside the project root are read and embedded in the
  Context Packet, which is printed to stdout and fed to the model as authoritative
  index evidence. The guard exists in this codebase and is simply not applied here.
- Confidence: CONFIRMED

---

### C92-F-04 — a half-stale index empties `fileSet`, silently disabling every lane's path-validation gate, and the retrieval is still reported as successful
- Severity: high
- Location: `src/core/codeintel/retriever.js:359-366`, `:126`, `:192`, `:225`
- Trigger: `files.json` absent or carrying a non-current `schemaVersion` while
  `symbols.json` is current — the ordinary partial/interrupted-refresh and
  schema-bump states. (`readArtifact:28-30` returns `null` on a schema mismatch.)
- Execution trace: `retrieve` → `readArtifact(files)` → `null`;
  `readArtifact(symbols)` → object → the `!filesArtifact && !symbolsArtifact` early
  return at `:359` does **not** fire → `fileItems = []` → `fileSet = new Set([])` →
  every downstream containment test is written as "empty set means no filter":
  `symbolLane` `if (fileSet.size === 0 || fileSet.has(sym.filePath))` (`:126`),
  `semanticLane` `if (fileSet.size > 0 && !fileSet.has(rel)) continue` (`:192`),
  `vectorLane` same at `:225` → any path any provider emits is accepted verbatim →
  anchors/evidence returned with no `omitted` entry naming the missing artifact, so
  `compileContext` and the caller treat the result as a complete, validated retrieval.
- Root cause: `fileSet` doubles as both "the indexed universe" and "the path allow-list",
  and an empty universe is interpreted as "allow everything" instead of "gate unavailable".
- Evidence:
```
retriever.js:359   if (!filesArtifact && !symbolsArtifact) {
retriever.js:360     omitted.push({ what: 'retrieval', why: 'index-missing' });
retriever.js:366   const fileSet = new Set(fileItems.map((f) => f.filePath));
retriever.js:126       if (fileSet.size === 0 || fileSet.has(sym.filePath)) {
retriever.js:192     if (fileSet.size > 0 && !fileSet.has(rel)) continue;
```
  From `/tmp/c92f/h4.mjs` (`files.json` at `schemaVersion: 7`, `symbols.json` at `8`):
  the retriever returned `[{"path":"../OUTSIDE_SECRET.txt",...}]` as an anchor, and
  `omitted` carried only `semantic-lane/unavailable` — nothing about `files.json`.
- Impact: (a) the only path-validation gate in the retrieval lane silently turns off in a
  routine partial-index state, which is what makes C92-F-03 reachable; (b) the packet
  claims a healthy retrieval while `files.json` is unusable, so neither the caller nor
  the model learns the index needs a refresh. `symbolLane` is the only lane that
  *requires* the empty-set bypass (line 126 vs the `size > 0` form used at 192/225) —
  the three gates do not even agree with each other.
- Confidence: CONFIRMED

---

### C92-F-05 — `notifyEdit` drops the `saturated` flag on the next merge, so truncated-away paths are treated as unchanged
- Severity: high
- Location: `src/core/codeintel/invalidation.js:97-98`
- Trigger: one `notifyEdit` batch pushes the dirty set past `DIRTY_MAX_PATHS` (5000) —
  a rebase, branch switch, codegen run or `yarn build` over a large tree — followed by
  any later `notifyEdit`.
- Execution trace: `notifyEdit` → `mergeOnce`: `merged.size = 5001` → `saturated = true`,
  `paths = [...merged].sort().slice(0, 5000)` permanently discards the sorted tail
  (here `zzz-victim.js`) → written with `saturated: true`. Next `notifyEdit(['src/a000000.js'])`
  → `mergeOnce` recomputes `saturated` from `merged.size` **only**, ignoring
  `current.saturated` → `5000 > 5000` is false → `saturated: false` written while a real
  edit is still missing from `paths`. Consumer side: `freshness.js:89` `readDirtySet` →
  `{ paths, saturated: false }` → `overlayEntriesManifest` sets `canReuse = true`
  (`:145`) → `!dirtyPaths.has('zzz-victim.js')` → reuses the stored pre-edit entry
  (`:151-152`) → `overlayHash` unchanged → `guardLevel` says `stale: false`.
- Root cause: `saturated` is recomputed from the current merge size instead of being
  latched (`current.saturated || merged.size > DIRTY_MAX_PATHS`), so the "this set is
  incomplete" marker is cleared while the set is still incomplete.
- Evidence:
```
invalidation.js:97     const saturated = merged.size > DIRTY_MAX_PATHS;
invalidation.js:98     const paths = [...merged].sort().slice(0, DIRTY_MAX_PATHS);
```
  `/tmp/c92f/h8.mjs`:
```
after saturating write: paths=5000 saturated=true  victim present=false
after next notifyEdit:  paths=5000 saturated=false  victim present=false   <== saturated flag LOST
snapshot taken, stale = false
after a REAL edit to the dropped path -> stale:false level:L0  <== EXPECTED stale:true
```
- Impact: incremental freshness trusts `dirty.json` as a complete change log, so a path
  silently dropped by saturation is reported unchanged forever — stale content served as
  fresh with no signal. `drainDirty` also resets `saturated` to `false`
  (`invalidation.js:151`) after handing it to the caller, so the marker survives exactly
  one read.
- Reachability caveat, stated plainly: `notifyEdit`/`drainDirty` currently have **no
  production caller** (only `tests/core/invalidation.test.js`, `tests/audit/codeintel.test.js`)
  — the *consumer* half is live (`freshness.js:89` on every `ukit code`, `readDirty` in
  `compiler.js:361`), so the bug fires against any `dirty.json` in this state, but today
  that state is produced only by the exported API, not by a wired-up edit hook. The
  defect is in the shipped exported contract; the blast radius is gated on wiring it up.
- Confidence: CONFIRMED (mechanism and consequence both reproduced end to end)

---

### C92-F-06 — `runDiagnostics` treats `timeoutMs` as a per-file timeout, not a deadline, and blocks the event loop for the whole run
- Severity: medium
- Location: `src/core/codeintel/diagnostics.js:94-116`, `:62-66`; `compiler.js:364-367`
- Trigger: `ukit code context "<task>" --diagnostics` (or
  `codeIntel.diagnostics.enabled: true`) with a non-empty dirty set.
- Execution trace: `compileContext` → `readDirty` → non-empty →
  `runDiagnostics(rootDir, dirty, { timeoutMs })` with `timeoutMs` defaulting to 8000 and
  `maxFiles` left at its 50 default → the `for (const relPath of inputs)` loop awaits
  `checkSyntax` one file at a time → each calls `spawnSync(process.execPath, ['--check', abs], { timeout: timeoutMs })`.
  `timeoutMs` bounds one spawn, so the loop's worst case is `50 × timeoutMs`; and because
  `spawnSync` is synchronous, the event loop is blocked for the entire duration.
- Root cause: a per-spawn timeout is used where a total deadline is needed, and the checks
  run on `spawnSync` inside an `async` function, so nothing else in the process can
  progress — no timer, hook deadline or abort can fire during the run.
- Evidence:
```
diagnostics.js:62     result = spawn(process.execPath, ['--check', absPath], {
diagnostics.js:63       timeout: timeoutMs,
diagnostics.js:105   for (const relPath of inputs) {
```
  `/tmp/c92f/h6.mjs`:
```
50 clean .js files: 960ms total; diagnostics=0
event-loop timer ticks during that window: 49 (expected ~96 if the loop were free)
files spawned when every check times out: 50  => worst-case wall = 50 x timeoutMs = 400s
entries returned: 50 | first: {"file":"d0.js","severity":"warning","message":"syntax check timed out after 8000ms","source":"syntax"}
```
- Impact: `--diagnostics` costs ~1s of blocked event loop for 50 clean files today, and
  the configured 8s budget is silently a 400s ceiling. A caller that wraps
  `compileContext` in a timeout cannot enforce it, because the deadline timer cannot fire
  while `spawnSync` holds the loop.
- Confidence: CONFIRMED

---

### C92-F-07 — `peek` mode discards all anchors with no `omitted` entry, while relations get one
- Severity: medium
- Location: `src/core/codeintel/compiler.js:326-347`
- Trigger: `ukit code peek <path>` (and any `--mode peek`).
- Execution trace: `compileContext` → `level = 'L0'` → `expandLanes = false`
  (`:326`) → `fitToBudget` is handed `anchors: []` and `relations: []` (`:330-331`) →
  `packet.anchors = fitted.anchors` = `[]` (`:348`). The `if (!expandLanes)` block at
  `:343-347` records a `why:'budget'` entry for every dropped relation but says nothing
  about the dropped anchors.
- Root cause: the L0 lane suppression is applied at the `fitToBudget` call site for both
  anchors and relations, but the compensating `omitted` bookkeeping was written for
  relations only.
- Evidence:
```
compiler.js:330       anchors: expandLanes ? (result.anchors ?? []) : [],
compiler.js:331       relations: expandLanes ? (result.relations ?? []) : [],
compiler.js:343   if (!expandLanes) {
compiler.js:344     for (const rel of result.relations ?? []) {
compiler.js:345       dropped.push({ what: `${rel.from}→${rel.to}`, why: 'budget' });
```
  `/tmp/c92f/h3.mjs`:
```
retriever anchors: [{"path":"src/a.js"}]
peek packet.anchors  = []
peek packet.evidence = [{"level":"L0","source":"index","why":"exact-path match for \"src/a.js\"","path":"src/a.js"}]
peek packet.omitted  = [{"what":"semantic-lane","why":"unavailable"}]
```
- Impact: a peek packet is indistinguishable from "the retriever found no anchors" — the
  packet's own completeness contract ("anything that does not fit lands in `omitted`",
  `compiler.js:33-35`) is violated for the anchors array specifically. Anchors are what
  the index-first loop reads to decide which file to open.
- Confidence: CONFIRMED

---

### C92-F-08 — the retriever's symbol-lane "enrichment" awaits `provider.symbols()` and throws the result away
- Severity: medium
- Location: `src/core/codeintel/retriever.js:384-393`
- Trigger: every `retrieve()` call whose symbol lane matched — i.e. every
  `ukit code search`/`context`/`impact` that hits a symbol name.
- Execution trace: `retrieve` → symbol lane non-empty → for each entry,
  `provider.supports(entry.path)` (a synchronous `fs.existsSync` on `symbols.json`,
  `providers.js:60-69`) then `await provider.symbols(entry.path)` → the resolved array is
  bound to nothing and `entry` is never mutated → anchors are emitted at `:435` from
  `entry.extra` alone, which `symbolLane` already populated at `:131`.
- Root cause: the enrichment call's return value is discarded, so the block is an awaited
  no-op with real I/O cost.
- Evidence:
```
retriever.js:384   // Enrich anchors with provider symbols when the lane matched (best-effort).
retriever.js:385   for (const entry of symbol) {
retriever.js:387       if (provider.supports(entry.path)) {
retriever.js:388         await provider.symbols(entry.path);
```
  `/tmp/c92f/h9.mjs` (instrumenting `IndexFileSyntaxProvider.prototype.symbols`):
```
provider.symbols() awaited 1 time(s) by the "enrichment" loop
resulting anchor: {"path":"src/a.js","symbol":"alpha","line":1}
-> nothing from provider.symbols() is on the anchor: the awaited result is discarded
```
- Impact: the documented anchor enrichment does not happen — anchors carry only the single
  symbol name/line that matched the query, never the file's other symbols — while the
  lane still pays a sync `existsSync` plus one `getFileOutline` load per matched file on
  the critical path of every retrieval. Either the feature is missing or the loop is dead
  code; both readings are bugs against the comment.
- Confidence: CONFIRMED

---

### C92-F-09 — `ANALOGY_RE` matches the bare word "like", misrouting ordinary prompts to `analogy` mode
- Severity: medium
- Location: `src/core/codeintel/router.js:38`
- Trigger: any prompt containing "like" as a plain verb or preposition, with no path
  mention and no error wording — e.g. `ukit code context "I would like to add a retry helper"`.
- Execution trace: `compileContext` → `routeTask` → `decide` → rules 2-6 miss →
  rule 7 `ANALOGY_RE.test(prompt)` matches on `like\b` → `mode: 'analogy'` →
  `level = 'L3'`, budget 4000 → `compiler.js:246` runs the `findAnalogies` Jaccard lane
  and the L3 `summarizeFile` lane instead of the explore/targeted retrieval the prompt
  called for.
- Root cause: `like\b` is an alternative inside the analogy alternation, so the single
  most common English filler verb is treated as an explicit "find me something similar"
  signal.
- Evidence:
```
router.js:38  const ANALOGY_RE = /\b(similar to|analogy|like\b|same as|pattern|equivalent)\b/i;
```
  `/tmp/c92f/h7.mjs`:
```
"I would like to add a retry helper" -> analogy | budget 4000 | similar-to / analogy pattern-search wording
"we like the current behaviour, keep it" -> analogy | budget 4000 | similar-to / analogy pattern-search wording
"Id like you to document the runtime" -> analogy | budget 4000 | similar-to / analogy pattern-search wording
"how does the retriever merge lanes" -> explore | budget 4000 | open-ended where/how/find/explore wording
```
- Impact: a large class of everyday prompts gets fingerprint-similarity evidence plus
  summaries instead of retrieval, and `packet.reasons` asserts "analogy pattern-search
  wording" — so the misroute looks deliberate to anyone reading the packet. Rule 7 is
  the last content rule before the fallbacks, so it shadows the `explore`/`peek`
  fallbacks for every such prompt.
- Confidence: CONFIRMED

---

### C92-F-10 — the vector lane re-embeds the entire corpus on every query, with all vectors live at once and no cache
- Severity: medium
- Location: `src/core/codeintel/vectorProvider.js:142-145`
- Trigger: every `retrieve()` call — `vectorLane` (`retriever.js:408`) runs
  unconditionally, and `createEmbeddingProvider` defaults to `HashedEmbeddingProvider`.
- Execution trace: `retrieve` → `vectorLane` → `createEmbeddingProvider(...)` constructs a
  **fresh** provider per call (no instance reuse) → `resolve()` builds a `docs` map over
  all of `files.json` + `symbols.json`, then
  `await Promise.all([...docs.entries()].map(async ([p, t]) => ({ ..., score: cosineSimilarity(queryVec, await this.embed(t)) })))`.
  `embed` has no `await` before `hashVectorize`, so every doc's 256-float array is
  allocated during the synchronous `.map()` pass and all N arrays are retained by their
  pending promises until the microtask queue drains.
- Root cause: no embedding cache and no batching — the corpus is re-vectorized per query
  and materialized in full rather than streamed in bounded chunks.
- Evidence:
```
vectorProvider.js:142     const scored = await Promise.all([...docs.entries()].map(async ([filePath, docText]) => ({
vectorProvider.js:144       score: cosineSimilarity(queryVec, await this.embed(docText)),
```
  `/tmp/c92f/h5.mjs` against this repo's real index (1708 files / 2555 symbols):
```
embed() calls for ONE query: 1709 (1 query + N corpus docs, no cache)
wall time: 36.8ms   heap delta: 6.7 MB   edges returned: 20
second identical query: 14.1ms, embed() calls now 3418
```
- Impact: ~1 embed + 1 live 256-float array per indexed file per query, scaling linearly
  with repo size (≈6.7 MB / 37 ms per 1.7k files here → ≈200 MB / ~1 s at 50k files),
  paid again on every identical query. The lane contributes 20 ranked paths for that
  whole cost.
- Confidence: CONFIRMED

---

### C92-F-11 — the L2 read lane reads an excerpt for every candidate, then the budget throws nearly all of them away
- Severity: medium
- Location: `src/core/codeintel/compiler.js:316-323`
- Trigger: any `ukit code context`/`impact` with routed depth ≥ 2, or any `--read`, on a
  query matching more than a couple of files.
- Execution trace: `compileContext` → `candidates` = the full evidence list (up to
  `codeIntel.retriever.limit`, default 20) → `for (const item of candidates)` awaits
  `readExcerpt` for **each** one (`:320`), each a full `fs.readFile` of the target file →
  only afterwards does `fitToBudget` (`:327`) walk the same list and drop everything past
  the token budget with `why: 'budget'`.
- Root cause: the excerpt reads happen before budget selection over the whole candidate
  list, contradicting the code's own comment ("attach excerpts to the top candidates
  only") — there is no top-N slice.
- Evidence:
```
compiler.js:316   // L2 read lane: attach excerpts to the top candidates only.
compiler.js:318     for (const item of candidates) {
compiler.js:320       const excerpt = await readExcerpt(rootDir, item.path);
```
  `/tmp/c92f/h10.mjs` (25 indexed files, `--mode targeted --read`, budget 2000):
```
mode=targeted --read : evidence KEPT with excerpt = 1 ; omitted why=budget = 19
budget: 1183/2000
=> readExcerpt() ran for every candidate (up to 20 files) but only 1 excerpt(s) survived the budget
```
- Impact: ~20 sequential file reads per read-lane compile to keep one excerpt — 19 of 20
  discarded. On the compile path this is the dominant I/O cost, and it also widens
  C92-F-03: every candidate path is fed to the unguarded `readExcerpt`, not just the ones
  that end up in the packet.
- Confidence: CONFIRMED

---

## Dropped

Candidates examined and rejected, with the reason:

- **`manifest.js` unbounded `Promise.all` file reads + permanent cache poisoning.**
  `scanManifest:154-163` reads every file in the repo concurrently with no limit, and an
  EMFILE under that fan-out stores `sha1: null`, which makes `snapshotMatches:132`
  (`typeof cached.sha1 === 'string'`) fail forever → full re-read on every subsequent
  call. Genuinely broken, but **`scanManifest` has no production caller** — only
  `tests/core/codeintel.test.js`. `ukit index refresh` uses `src/index/*`, not this file.
  Not reachable in an actual execution path; dropped per the rules.
- **`cochange.js` unbounded pair growth + double artifact parse in `impactSet`.**
  `mineCoChanges` can emit up to ~600k pairs (500 commits × 1225 pairs) with no cap, and
  `impact.js:257`+`:262` parse `cochange.json` twice per impact query. But
  `mineCoChanges` is test-only, `cochange.json` is never produced in production, so
  `readCoChanges` returns null at the first call and `coChangeEdges` is never reached.
  Dead in practice.
- **`buildGraphArtifact` / `JsonGraphStore` issues** (bare specifiers like `lodash`
  becoming `kind:'file'` nodes via the `?? imp.to` fallback at `graph.js:108`;
  `edgesFrom`/`query` doing O(edges) linear filters). No production caller —
  `tests/core/graphStore.test.js` only.
- **Symlink recursion in `manifest.js` `walk`.** Investigated as the cyclic-graph
  candidate; `Dirent.isDirectory()` is lstat-based, so a symlinked directory is neither
  descended nor emitted. No infinite recursion exists. (The inverse — symlinked trees
  like `.codex/skills/` being silently skipped — is a coverage gap, but `scanManifest`
  is test-only, see above.)
- **`freshness.js writeSnapshot` non-atomic, unlocked double write.** Concurrent writers
  can tear `freshness-<branch>.json` / `freshness.json`, but `readSnapshotFile:243`
  catches the parse failure → `null` → `stale: true`, `repairLevel → 'L2'`. Degrades
  safely; no stale-as-fresh outcome. Same for the branch/legacy alias pair: `readSnapshot`
  prefers the branch file, and a cross-branch legacy read is still caught by the
  `headSha` component of identity.
- **Uncapped `fs.stat` loop in `overlayEntriesGit`** (`freshness.js:103-114`, no
  equivalent of `NON_GIT_MANIFEST_CAP`). Plausible on a repo with thousands of untracked
  files, but I could not demonstrate a real trigger: this repo yields 4 dirty paths and
  `git status --porcelain -z` runs in 0.01-0.02s. Evidence too thin.
- **`router.js` `PATH_RE` matching non-path slash pairs** (`CI/CD`, `24/7` → `targeted`).
  Real but a heuristic-tuning judgement, not a defect with a definable correct answer;
  and `matchAll` on the module-level `/g` regex is safe (it clones, never mutating
  `lastIndex`).
- **`semanticProvider.js` `MAX_FILES = 200` silent truncation reported as `no-match`**,
  and `pushEdge`'s `limit` truncation carrying no marker. Correct to flag in principle,
  but `codeIntel.providers.semantic` defaults to `'null'`, so `TypeScriptSemanticProvider`
  is off unless explicitly configured; I could not establish a default-config execution
  path. Also `#boundedFiles:85` `path.resolve(this.projectRoot, ctx.file)` accepts an
  escaping `ctx.file` — but no caller in this repo passes `ctx.file` at all.
- **`providers.js` `registerProvider` can pre-empt the `index-file` builtin** by
  registering that name before `ensureBuiltins()` runs (`registeredNames` is populated
  lazily). No caller does this; theoretical.
- **`impact.js` `frontierCheck('rev')` called unconditionally at `:248`** even for
  `direction: 'dependencies'`. Harmless: with no `'rev'` keys in `sideHop` the loop
  cannot return true.
- **`impact.js` `queue.shift()` O(n²)** and `emitEdge` running before the node-cap check
  (so `edges` is not bounded by `maxNodes`). Bounded by total graph size; no concrete
  failure demonstrated.
- **`analogy.js` per-file fingerprinting over the whole index.** Same shape as C92-F-10
  but only on `analogy` mode and measurably cheaper; not separately reported.
- **Twin divergence `src/**` vs `.claude/**` vs `template_project/.claude/**`.** Checked:
  there is no codeintel twin in either adapter tree. The only freshness-named file there
  is `runtime/memory-freshness.mjs` (present and byte-identical in both `.claude/` and
  `template_project/.claude/`), which belongs to the memory lane and is already covered
  by C90. Nothing to diff for group F.
