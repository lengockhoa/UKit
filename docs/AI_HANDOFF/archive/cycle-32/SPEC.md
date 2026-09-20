# SPEC — C32: Self-Improvement phases 2–4 (feedback capture, promotion lanes, tuning loop)

Goal: ship the remaining roadmap increments after C31's observability phase —
labeled wrong-route feedback events (derived + user-labeled), skill
trigger-accuracy and retriever lane-contribution roll-ups, promotion lanes
(`ukit memory learn` / `promote` / `episode`), and an advisory `learning.*`
config namespace + tuning-suggestion loop. Advisory-first continues: nothing
in this cycle changes routing decisions, lane weights, or gate behavior.

## 0. Locked decisions (confirmed 2026-09-20)

1. **Spec is derived.** No external consultant spec exists; this document is
   built from `docs/research/2026-09-20_self-improvement-surface-audit.md` §7,
   `archive/cycle-31/SPEC.md` §1 roadmap, and direct source reads
   (route-task.mjs audit entry, retriever.js lanes, memory.js subcommands,
   runtimeConfig.js validator, storeV2 exports).
2. **Advisory over behavioral.** No auto-applied tuning, no routing changes,
   no auto-promotion into memory. Writes to memory happen only through the
   existing human-invoked CLI surface (`ukit memory *`) — a hook may *invoke*
   `ukit memory episode` but the write is gated by `learning.episodes.autoWrite`
   (default `false`).
3. **No new runtime dependencies.** Plain ESM Node, matching
   `classifyHang.js`/`failurePatterns.js` precedent: never throws, evidence
   only.
4. **Standalone `.mjs` discipline.** `.claude/ukit/index/route-task.mjs` cannot
   import `src/`; telemetry changes there are inline and copied byte-identical
   to `templates/.claude/ukit/index/route-task.mjs`. Hooks ship in both
   `.claude/hooks/` and `templates/.claude/hooks/`; settings changes in both
   `.claude/settings.json` and `templates/.claude/settings.json`.
5. **config.json live file untouched.** `templates/ukit/storage/config.json`
   gains the `learning` block + `_help` entries; the repo's own
   `.ukit/storage/config.json` is NOT edited (read-side merge provides
   defaults). `learning` validation is optional-present: an absent section is
   valid on old installs; defaults merge in on read.
6. **MEMORY.md promotion is marker-bounded.** `ukit memory promote` manages
   only a `## ukit-learned` block delimited by `<!-- ukit-learned:start -->` /
   `<!-- ukit-learned:end -->`; prose outside markers is never touched.

## 1. Roadmap status

| Phase | Theme | Items | Status |
|---|---|---|---|
| 1 | Observability | route-outcome join, `ukit metrics`, v2 memory lane, failure mining | done (C31) |
| 2 | Feedback capture | labeled wrong-route events (rescue/re-route/stalled + user-labeled); skill trigger-accuracy roll-up; per-lane retriever contribution stats | **C32: TASK-227/228/229** |
| 3 | Promotion lanes | repeated failure signatures → pending candidates (`ukit memory learn --apply`); approved records → MEMORY.md `## ukit-learned` block; episode auto-write at session end | **C32: TASK-230/231** |
| 4 | Tuning loop | `learning.*` config namespace; advisory lane-weight/escalation tuning suggestions artifact | **C32: TASK-232** |

## 2. Module layout (paths relative to repo root)

| File | Purpose | Task |
|---|---|---|
| `src/diagnostics/ledgerFiles.js` | shared bounded ledger scan helper extracted from failurePatterns.js | 227 |
| `src/diagnostics/failurePatterns.js` | switch to shared helper (behavior identical) | 227 |
| `src/diagnostics/feedbackEvents.js` | `collectFeedbackEvents()` — labeled wrong-route events | 227 |
| `src/cli/commands/feedback.js` | `ukit feedback "<text>"` — user-labeled correction event | 227 |
| `src/cli/index.js` | `feedback` dispatch + help line | 227 |
| `.claude/ukit/index/route-task.mjs` + `templates/.../route-task.mjs` | `skillIds` on audit entry (identical copies) | 228 |
| `src/core/codeintel/retriever.js` | append lane-event JSONL telemetry | 228 |
| `src/diagnostics/skillAccuracy.js` | `collectSkillAccuracy()` — per-skill outcome join | 229 |
| `src/diagnostics/laneStats.js` | `collectLaneStats()` — per-lane contribution stats | 229 |
| `src/cli/commands/metrics.js` | new sections: feedback, skills, retriever-lanes | 229 |
| `src/cli/commands/metrics.js` | `learning` section (lazy import, `n/a` degrade) — same file, serialized by dep 229→232 | 232 |
| `src/learning/patternProposals.js` | `proposeFromPatterns()` — mined signatures → pending candidates | 230 |
| `src/cli/commands/memory.js` | `learn`, `promote`, `episode` subcommands (230 adds `learn`; 231 adds `promote`/`episode`) | 230/231 |
| `templates/docs/MEMORY.md` + docs/MEMORY.md promotion writer in `memory.js` | `## ukit-learned` marker block | 231 |
| `.claude/hooks/session-episode.sh` + `templates/.claude/hooks/` copy | SessionEnd → `ukit memory episode` | 231 |
| `manifests/platform.full.yaml` | `hook-session-episode` item (required by `tests/manifest/settingsHookCoverage.test.js` for every settings-wired hook) | 231 |
| `.claude/settings.json` + `templates/.claude/settings.json` | SessionEnd hook wiring (identical) | 231 |
| `src/core/runtimeConfig.js` | `learning` defaults + optional-present validation | 232 |
| `src/learning/tuning.js` | `computeTuningSuggestions()` — advisory suggestions | 232 |
| `templates/ukit/storage/config.json` | `learning` block + `_help` entries | 232 |
| `docs/UKIT_INTERNALS.md` | learning surface documentation (§15) | 232 |

## 3. FR-201 — Labeled wrong-route feedback events (TASK-227)

### 3a. `src/diagnostics/ledgerFiles.js` (extracted shared helper)

Extract `isLedgerFilename`, `listLedgerFiles(dir, limit)` from
`failurePatterns.js` into `src/diagnostics/ledgerFiles.js` and re-export them;
`failurePatterns.js` imports from there. Public shape:

```js
export function isLedgerFilename(name)   // boolean — same rules as C31
export async function listLedgerFiles(dir, limit)  // mtime-desc names, bounded
export const LEDGER_DIR_REL              // '.ukit/storage/cache/exec-ledger'
```

`failurePatterns.js` behavior must stay byte-identical observable (existing
`tests/core/failurePatterns.test.js` still green).

### 3b. `src/diagnostics/feedbackEvents.js`

```js
export async function collectFeedbackEvents(projectRoot,
  { limitLedgers = 500, minRepeat = 2 } = {})
// → { generatedAt, auditRowsScanned, ledgersScanned,
//     byKind: { rescue, 're-route', 'repeat-stall', 'user-correction' },
//     events: [ { ts, kind, requestKey?, targetFile?, taskType?,
//               executionMode?, detail, source: 'derived'|'manual' } ] }
```

- `rescue`: route-audit entry with `rescueMode != null` →
  `detail = rescueMode` value.
- `repeat-stall`: audit entry with `repeatCount >= minRepeat` and no matching
  ledger `writeSucceeded` (join by `requestKey`; unmatched audit → stall stands).
- `re-route`: two audit entries sharing `promptFingerprint` + `targetFile`
  where the later entry has a different `executionMode` and
  `wideningBlocked !== true`; emit on the later entry,
  `detail = "<prevMode>→<newMode>"`. Pair only consecutive entries of the same
  fingerprint (audit is newest-first — compare entry i with next-newer entry).
- `user-correction`: manual labels from
  `.ukit/storage/cache/feedback-manual.jsonl`, one JSON object per line —
  write schema `{ts, text, targetFile?, sessionId?}` (§9); reader is
  field-tolerant (ignores unknown keys, treats a legacy `context` key as
  optional extra) → `detail = text`.
- Events sorted by `ts` desc, cap 200. `byKind` counts all events (before cap).
- Never throws; malformed inputs → zeroed result with `error` field.
- Result persisted to `.ukit/storage/learning/feedback-events.json` (tmp+rename
  atomic write; write failure non-fatal). `learning/` dir created on demand.
- Gated by config `learning?.feedback?.enabled !== false` (default true when
  `learning` absent — namespace lands in TASK-232, so read defensively).

### 3c. `ukit feedback` command

`src/cli/commands/feedback.js` + dispatch in `src/cli/index.js`:

- `ukit feedback "<text>" [--target <file>]` → appends
  `{ts, text, targetFile?, sessionId?}` to
  `.ukit/storage/cache/feedback-manual.jsonl`, prints `feedback recorded`.
  `sessionId` = `process.env.UKIT_SESSION_ID` when set (the SessionEnd hook
  exports it; see §7b) — omitted otherwise, no other env consulted.
- `ukit feedback --list` → prints collected events roll-up (delegates to
  `collectFeedbackEvents`).
- `ukit feedback --help` → usage. Missing/empty text without `--list` →
  error exit 1. Never writes when `--list`.
- JSONL append is best-effort atomic-per-line (single `appendFile`), creating
  the dir; failure → stderr + exit 1.

## 4. FR-202 — Telemetry emitters (TASK-228)

### 4a. `skillIds` on route-audit entries

In `buildRouteAuditEntry` (route-task.mjs ~3785, both copies):

- Add `skillIds: (route?.activeSkills ?? state?.activeSkills ?? [])
  .map((s) => s?.id).filter(Boolean).slice(0, 8)` — `[]` when none.
- Do NOT add to `dedupeKey` or any fingerprint input: telemetry must not
  change route identity.
- Copy the file byte-identical to `templates/.claude/ukit/index/route-task.mjs`
  after editing (parity tests enforce this).

### 4b. Retriever lane telemetry

In `src/core/codeintel/retriever.js`, inside `retrieve()` after merge:

- Append one JSONL line to `.ukit/storage/cache/retriever-lanes.jsonl`:
  `{ts, query: <sha of query — NOT raw text>, mode, lanes: { <lane>:
  {hits: n, weightUsed: w, omitted?: why} }, mergedPaths: [<top limit paths>],
  merge: 'rrf'|'concat'}`.
- `query` = sha256 hex of the query string (no raw prompts on disk).
- Writes are fire-and-forget: `await` is NOT required, errors swallowed via
  `.catch(() => {})` on a sync-safe helper; a telemetry failure must never
  break `retrieve()`.
- Cap: if file > 256 KiB, truncate to newest ~2000 lines on next write (same
  best-effort, failure non-fatal).
- Only runs when a merge result exists (skipped entirely if `retrieve` returns
  early with no lanes).

## 5. FR-203 — Skill accuracy + lane stats + metrics sections (TASK-229)

### 5a. `src/diagnostics/skillAccuracy.js`

```js
export async function collectSkillAccuracy(projectRoot, { limitLedgers = 500 } = {})
// → { generatedAt, joined, skills: { <skillId>: { triggers, joined,
//      writeOk, writeFail, verifyOk, verifyFail, rescue, accuracy } } }
```

- Joins route-audit entries carrying `skillIds` (FR-202) to exec-ledger via
  `requestKey` (same join discipline as `routeOutcomes.js`).
- Per skill: `triggers` = audit rows listing it; `joined` = those matched to a
  ledger; `accuracy = joined === 0 ? null : writeOk / joined`; `verifyOk`/
  `verifyFail`/`rescue` reported as separate counters for nuance.
- Skills with `triggers >= 2 && accuracy !== null && accuracy < 0.5` are also
  copied into a `lowAccuracy` array (id + accuracy) for quick scanning.
- Never throws; writes `.ukit/storage/learning/skill-accuracy.json` artifact
  (tmp+rename, non-fatal). Gated `learning?.feedback?.enabled !== false`.

### 5b. `src/diagnostics/laneStats.js`

```js
export async function collectLaneStats(projectRoot, { maxEvents = 2000 } = {})
// → { generatedAt, events, lanes: { <lane>: { retrievals, totalHits,
//      exclusive, avgWeight, contribution } }, empty }
```

- Reads `.ukit/storage/cache/retriever-lanes.jsonl` (FR-202b).
- Per lane: `retrievals` = events where lane had `hits > 0`; `totalHits`;
  `exclusive` = count of merged paths contributed ONLY by this lane
  (recompute per event: lane path sets vs mergedPaths — emitters include each
  lane's path list? NO — emitters include per-lane `hits` count only, so
  `exclusive` is approximated as events where this lane is the sole lane with
  `hits > 0`); `avgWeight` = mean `weightUsed`;
  `contribution = retrievals / max(1, events)`.
- `empty: true` + zeroed lanes when file missing/empty. Never throws.

### 5c. metrics sections

`src/cli/commands/metrics.js` gains (lazy-imported, degrade to `n/a` per
existing `failurePatterns` pattern):

- `feedback` section: `byKind` counts + last 5 events (kind · detail).
- `skills` section: per-skill `triggers/joined/accuracy` table + `lowAccuracy`.
- `retriever-lanes` section: per-lane `retrievals/contribution` table.
- `--json` output gains `feedback`, `skillAccuracy`, `laneStats` keys.
- Degrade: missing module or missing artifact → `n/a` line, never non-zero.

## 6. FR-204 — Pattern proposals via `ukit memory learn` (TASK-230)

### 6a. `src/learning/patternProposals.js` (new `src/learning/` dir)

```js
export async function proposeFromPatterns(projectRoot, projectId,
  { minCount = 3, dryRun = true } = {})
// → { generatedAt, patternsScanned, eligible, proposed: [{signature,text,
//      status: 'proposed'|'duplicate'|'skipped'}], dryRun }
```

- Reads `.ukit/storage/cache/failure-patterns.json` (C31 artifact; re-mines
  via `mineFailurePatterns` lazily if absent — lazy import, degrade to empty).
- Eligible: `count >= minCount` and `sessions >= 2` (seen across sessions).
- Text template: `Verification pattern "${signature}" failed ${count}× across
  ${sessions} sessions — check ${files[0] ?? 'the affected files'} before retrying.`
- Dedupes against existing pending candidates AND active records
  (normalized text compare + signature in `meta.signature`).
- `dryRun: false` → calls `proposePatternCandidate(projectRoot, projectId,
  { text, category: 'failure-pattern', signature })` from
  `src/core/memory/store.js` for each eligible non-duplicate; the store's own
  dedupe is the last line of defense.
- Never throws; returns `error` field on failure. Nothing auto-promotes —
  candidates stay `pending` for human `ukit memory approve`.

### 6b. `ukit memory learn` subcommand

In `src/cli/commands/memory.js` (insert near `propose` handling):

- `ukit memory learn` → dry-run preview (default): table of eligible
  signatures + would-be text + `duplicate` markers.
- `ukit memory learn --apply` → `dryRun: false`, writes pending candidates,
  prints count proposed/skipped.
- `ukit memory learn --min <n>` → override `minCount`.
- `--project <id>` reuse existing flag resolution; default = detected
  projectId (same as `propose`).
- Help/usage lines updated; unknown flags → error exit 1.

## 7. FR-205 — MEMORY.md promotion + session episode (TASK-231)

### 7a. `ukit memory promote`

In `src/cli/commands/memory.js`:

- Collects approved `project_rule`/`procedure` v2 records for the detected
  project (`status === 'active'`, `created_by !== 'migration'` — the literal
  value `migrate.js` stamps on every migrated v1 record; intent: exclude
  bulk-migrated legacy records from auto-promotion — `meta.legacyStatus` not
  `pending`), maps to one bullet each:
  `- [<type>] <text>  <!-- mem:<id> -->`.
- Renders into `docs/MEMORY.md` between `<!-- ukit-learned:start -->` and
  `<!-- ukit-learned:end -->` markers, under `## ukit-learned` heading
  appended at EOF when markers absent; existing markers → content inside is
  regenerated wholesale. Missing `docs/MEMORY.md` → create with just the
  block. Write via tmp+rename.
- `promote --dry-run` → print rendered block, no write.
- Idempotent: two consecutive runs produce identical file. Records whose id
  already appears in a `mem:<id>` comment outside the managed block are
  skipped (user promoted manually).
- Print `promoted: N records → docs/MEMORY.md` (or dry-run variant).

### 7b. `ukit memory episode` + SessionEnd hook

- `ukit memory episode` → builds one `episode` record from the exec-ledger
  file for the resolved session. Session resolution order (first hit wins):
  1. `--session <id>` flag → `<exec-ledger>/<safeSegment(id)>.json`;
  2. `process.env.UKIT_SESSION_ID` (exported by the SessionEnd hook from the
     stdin payload's `session_id`, matching `execution-ledger.mjs`
     `sessionIdentity`);
  3. fallback: most-recently-modified `*.json` in `exec-ledger/` — accepted
     semantics for bare CLI use (may pick a different interleaved session;
     dedupe by `meta.ledgerKey` still applies).
  Text =
  `Session <sessionId>: <writeOk|writeFail>, verify=<ok|fail|not-run>,
  <n> receipts, last command <head of last receipt.command>`; truncated to
  ~300 chars. `scope: 'session'`, `valid_until` = now +
  `memoryV2.episodeTtlDays` days, `created_by: 'episode-hook'`,
  `meta: {sessionId, ledgerKey}`.
- Dedupe: skip write if a record with same `meta.ledgerKey` already exists.
- Writes via `addRecord` from `src/core/memory/storeV2.js` (v2 path only;
  honors `memoryV2.enabled !== false`; disabled → print `episode: skipped
  (memoryV2 disabled)` and exit 0).
- `--dry-run` prints text without writing. No ledger for the resolved session
  (and no ledgers at all under fallback) → `episode: nothing to record`,
  exit 0.
- Hook: `.claude/hooks/session-episode.sh` + identical
  `templates/.claude/hooks/session-episode.sh` — reads the SessionEnd stdin
  payload's `session_id` and exports `UKIT_SESSION_ID` for the CLI call;
  reads `.ukit/storage/config.json` via a bounded grep/jq-free parse (matching
  existing hook style), exits 0 unless `learning.episodes.autoWrite === true`
  AND `ukit` is on PATH; then runs `ukit memory episode` with output
  discarded. Always exit 0, never blocks. `UKIT_HOOK_CHAIN_RUNNER`-safe
  (no decision JSON emitted). A `hook-session-episode` item in
  `manifests/platform.full.yaml` (same shape as existing `hook-*` entries)
  is required — `settingsHookCoverage` fails otherwise.
- Wiring: `SessionEnd` hook entry added to `templates/.claude/settings.json`
  AND `.claude/settings.json`, identical shape to existing hook blocks
  (`timeout: 8`).

## 8. FR-206 — `learning.*` namespace + tuning suggestions (TASK-232)

### 8a. runtimeConfig changes (`src/core/runtimeConfig.js`)

- Defaults gain:
  ```js
  learning: {
    feedback: { enabled: true, maxEvents: 200 },
    proposals: { minCount: 3, minSessions: 2 },
    episodes: { autoWrite: false },
    tuning: { enabled: true, applyMode: 'manual' },
  }
  ```
- Validation: `learning` is **optional-present** — absent → valid (old
  configs); present-and-not-object → error. Per-key checks via existing
  `pushBooleanError`/`pushPositiveNumberError` helpers; `tuning.applyMode` ∈
  `{'manual','off'}` (only 'manual' this cycle; 'off' disables computation).
- `templates/ukit/storage/config.json` gains the `learning` block (same
  values) + `_help.cac_chinh_sua_thuong_gap` entries for
  `learning.episodes.autoWrite` (Vietnamese, existing style).

### 8b. `src/learning/tuning.js`

```js
export async function computeTuningSuggestions(projectRoot) => {
  generatedAt, applied: [], suggestions: [
    { target: 'codeIntel.retriever.weights.<lane>', current, suggested,
      evidence: {events, contribution, reason} },
    { target: 'orchestration.escalation.debugLoopThreshold', current,
      suggested, evidence: {repeatCount p90, reason} },
  ], skipped: [{target, reason}]
}
```

- Reads `laneStats`/`skillAccuracy`/`feedback-events` artifacts (lazy imports
  + artifact reads; missing → `skipped` with reason, never throws).
- Lane weight rule (deterministic, clamped): if `events >= 50` and a lane's
  `contribution < 0.02` while another's > 0.5 → suggest `±0.1` step toward the
  dominant lane, clamped to `[0.1, 2.0]`. Otherwise no weight suggestions.
- Escalation rule: if `repeat-stall` events ≥ 10 → suggest
  `debugLoopThreshold` one step lower (min 1). Advisory text only.
- `applyMode` must be `'manual'` — any other behavior is out of scope.
- Writes `.ukit/storage/learning/suggestions.json` (tmp+rename).
- `ukit metrics` gains a `learning` section: pending suggestion count +
  targets (lazy import, `n/a` degrade).

### 8c. docs

`docs/UKIT_INTERNALS.md` gains a `Learning loop` subsection listing the
namespace keys, artifact paths, and the advisory-only contract.

## 9. Schemas

- `feedback-manual.jsonl` line: `{ts: <ms>, text: string, targetFile?: string, sessionId?: string}`.
- `feedback-events.json`: result of `collectFeedbackEvents` (§3b).
- `retriever-lanes.jsonl` line: `{ts, query: <sha256 hex>, mode, lanes: {<lane>: {hits, weightUsed, omitted?}}, mergedPaths: string[], merge}`.
- `skill-accuracy.json`: result of `collectSkillAccuracy` (§5a).
- `suggestions.json`: result of `computeTuningSuggestions` (§8b).
- Audit entry gains `skillIds: string[]` (§4a) — additive, consumers must tolerate absence.

## 10. Non-goals (this cycle)

- No auto-applied tuning (applyMode 'manual' only; no writer for weights).
- No routing-behavior changes from feedback/accuracy signals.
- No MEMORY.md prose edits outside the `ukit-learned` markers.
- No new adapter hook coverage beyond claude settings.json (codex/omp/
  antigravity wiring deferred).
- No changes to `ukit memory` v1 paths; `learn`/`promote`/`episode` are
  v2-only surfaces.
- No raw prompt/query text in any new artifact (hashed or structured only).

## 11. Interfaces between tasks

- TASK-227 produces `ledgerFiles.js` helpers + `feedback-events.json` schema;
  consumed by TASK-229 (metrics feedback section) and TASK-232 (tuning).
- TASK-228 produces `skillIds` audit field + `retriever-lanes.jsonl` schema;
  consumed by TASK-229 collectors.
- TASK-229 produces `skill-accuracy.json` + metrics sections; consumed by
  TASK-232.
- TASK-230 produces `proposeFromPatterns` + `ukit memory learn`; consumed by
  nothing in-cycle (human approval path).
- TASK-231 produces `promote`/`episode` subcommands + hook; gated by
  `learning.episodes.autoWrite` which TASK-232 defaults — reads must be
  defensive (`learning?.episodes?.autoWrite === true`) so ordering is safe.

## 12. Risks

- **Absent telemetry on fresh installs** → every collector returns zeroed/
  `empty` results; metrics prints `n/a`/zero tables, exit 0.
- **Mirror drift** (route-task.mjs, hooks, settings) → byte-identical copies;
  enforced by existing suites — `tests/consistency/templateParity.test.js`
  (`.claude/hooks` ↔ `templates/.claude/hooks` byte-for-byte) and
  `tests/manifest/settingsHookCoverage.test.js` (settings hook refs ↔
  manifest ↔ live mirror). These suites are run in TASK-231's verification
  and at the wave-3 boundary.
- **`learning` validation breaking old configs** → optional-present
  validation; defaults merge on read.
- **Episode hook noise** → gated default `false`; hook always exits 0;
  dedupe by `meta.ledgerKey`.
- **Self-reference** → suggestions/feedback computed over this repo's own
  telemetry stay advisory; nothing feeds routing in-cycle.
- **secret leakage in query hash** → sha256 only, never raw query.

## 13. Test conventions

- `src/diagnostics/*` → `tests/core/` (e.g. `feedbackEvents.test.js`,
  `skillAccuracy.test.js`, `laneStats.test.js`).
- `src/learning/*` → `tests/core/` (`patternProposals.test.js`,
  `learningTuning.test.js`).
- CLI subcommands → `tests/cli/` (`feedbackCommand.test.js`; extend
  `memoryCommand.test.js`; extend `metricsCommand.test.js`).
- route-task audit field → `tests/handoff/cycle32/route-audit-skillids.test.mjs`
  (node --test; import the standalone `.mjs`).
- retriever telemetry → extend `tests/index/` retriever tests or new
  `tests/index/retrieverTelemetry.test.js`.
- hook → `tests/hooks/sessionEpisode.test.js`.
- runtimeConfig → `tests/core/runtimeConfig.test.js` extension.

## 14. Verification strategy

Per-task TDD RED→GREEN; per-task narrowed vitest selection per RULES §Test
selection (tests-map.json first, `yarn test:release-core` floor); full
`yarn test` at wave boundaries. `ukit metrics` + `ukit memory learn|promote|
episode` smoke-verified against this repo's live `.ukit/storage/`.

## 15. Rollback

All artifacts are additive; `git revert` per wave. `skillIds` field is
backward-compatible (absent on old entries → collectors count `triggers` only
for entries that carry it). Removing the `SessionEnd` wiring = revert
settings.json block; hook file itself is inert without it.
