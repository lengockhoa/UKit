# PLAN — C32: Self-Improvement phases 2–4

## 1. Intent

Continue the self-improvement roadmap from C31 (observability shipped).
C32 scope: **phase 2** feedback capture (labeled wrong-route events, skill
trigger accuracy, per-lane retriever stats), **phase 3** promotion lanes
(`ukit memory learn` / `promote` / `episode` + SessionEnd hook), **phase 4**
tuning loop (`learning.*` config namespace + advisory suggestions).
User instruction: "Continue the self-improvement roadmap from C31 … phases
2–4 per audit + C31 SPEC roadmap." No open questions — autonomy window closed
with scope already defined by the archived roadmap.

## 2. Scope

- In: FR-201 feedback events + `ukit feedback`; FR-202 telemetry emitters
  (audit `skillIds`, retriever lane JSONL); FR-203 accuracy/lane roll-ups +
  metrics sections; FR-204 pattern proposals; FR-205 MEMORY.md promote +
  episode auto-write; FR-206 `learning.*` + tuning suggestions.
- Out: applied tuning, routing changes, MEMORY.md prose edits, non-claude
  adapter hook wiring (SPEC §10).
- Base branch: `main` (verified clean modulo RUN.md cursor at plan time).

## 3. Approach

Follow C31 conventions exactly: never-throws advisory collectors under
`src/diagnostics/` (+ new `src/learning/` for promotion/tuning code),
artifacts under `.ukit/storage/cache/` and `.ukit/storage/learning/`,
atomic tmp+rename writes, lazy imports in `metrics.js`, byte-identical
`.mjs`/hook mirrors. Wave plan (max parallel 2, no shared target files
inside a wave):

- **Wave 1** — TASK-227 (feedback events + `ukit feedback`) ∥ TASK-228
  (telemetry emitters: audit `skillIds` + lane JSONL). Disjoint files.
- **Wave 2** — TASK-229 (skillAccuracy + laneStats + metrics sections; deps
  227, 228) ∥ TASK-230 (`src/learning/patternProposals.js` + `memory learn`).
- **Wave 3** — TASK-231 (`memory promote`/`episode` + SessionEnd hook; dep
  230 for `memory.js` serialization) ∥ TASK-232 (`learning.*` + tuning +
  metrics learning section; dep 229). 231/232 share no files.

## 4. Test Plan (TDD)

- New collectors: unit tests with fixture ledgers/audit/jsonl under tmp dirs —
  happy path, malformed input, missing dirs, caps, dedupe.
- `ukit feedback`: append + `--list` + missing-text error path.
- Audit `skillIds`: `tests/handoff/cycle32/` spawn-test asserting field on
  both state paths; parity test already covers mirror.
- `memory learn`: dry-run prints eligible; `--apply` writes pending records;
  dedupe vs existing pending/active.
- `memory promote`: marker insert/replace/idempotence/manual-skip; missing
  file creation; `created_by === 'migration'` records excluded.
- `memory episode`: dedupe by ledgerKey, memoryV2 disabled path, dry-run;
  session resolution `--session` → `UKIT_SESSION_ID` → most-recent ledger.
- Hook: `session-episode.sh` exits 0 when config absent/false; config-parse
  fixture test; exports `UKIT_SESSION_ID` from stdin `session_id`.
- Mirror parity: existing `templateParity` + `settingsHookCoverage` suites
  cover hook byte-parity and settings↔manifest wiring — TASK-231 must add the
  `hook-session-episode` manifest item and keep both suites green.
- runtimeConfig: `learning` defaults merge + optional-present validation.
- Wave boundary: full `yarn test` regression net per RULES.

## 5. Verification Commands

```bash
yarn test tests/core/feedbackEvents.test.js tests/cli/feedbackCommand.test.js
node --test tests/handoff/cycle32/route-audit-skillids.test.mjs
yarn test tests/index/retrieverTelemetry.test.js
yarn test tests/core/skillAccuracy.test.js tests/core/laneStats.test.js tests/cli/metricsCommand.test.js
yarn test tests/core/patternProposals.test.js tests/cli/memoryCommand.test.js
yarn test tests/hooks/sessionEpisode.test.js tests/core/runtimeConfig.test.js tests/core/learningTuning.test.js
yarn test tests/consistency/templateParity.test.js tests/manifest/settingsHookCoverage.test.js
yarn test   # wave-boundary net
```

## 6. Acceptance Criteria

- All task tests PASS; `yarn test` green at each wave boundary.
- `ukit metrics` shows feedback/skills/retriever-lanes/learning sections;
  `n/a` degrade when artifacts absent; exit 0.
- `ukit memory learn` dry-run lists mined signatures; `--apply` creates
  pending candidates only.
- `ukit memory promote` is idempotent and confined to ukit-learned markers.
- `ukit memory episode` dedupes and no-ops cleanly without a ledger.
- Mirror parity intact (route-task.mjs, hooks, settings).
- No routing/gate/memory-write behavior changes outside the new CLI surfaces.

## 7. Task Inventory

| Task | Title | Size | Deps | Wave |
|------|-------|------|------|------|
| TASK-227 | Feedback events collector + `ukit feedback` | M | — | 1 |
| TASK-228 | Telemetry emitters (audit skillIds + lane JSONL) | M | — | 1 |
| TASK-229 | Skill accuracy + lane stats + metrics sections | M | 227, 228 | 2 |
| TASK-230 | `ukit memory learn` pattern proposals | M | — | 2 |
| TASK-231 | `memory promote` + `memory episode` + SessionEnd hook | L | 230 | 3 |
| TASK-232 | `learning.*` config + tuning suggestions | M | 229 | 3 |

## Planner Report

- PLANNER_MODEL: claude-opus-4-6 (unic-smart) — main session, handoff-planner lane
- Source reads: audit §7, C31 SPEC, route-task.mjs audit/emit sites, retriever.js lanes, memory.js subcommands, storeV2 exports, runtimeConfig validator, settings.json hooks.
- Risks noted in SPEC §11/§12; no needs_breakdown — all tasks carry concrete test plans.
- Rev 1 (2026-09-20): applied all 5 round-1 review findings — §7a `created_by` literal corrected to `'migration'`; §7b session resolution order specified (`--session` → `UKIT_SESSION_ID` → latest ledger); §3b/§3c/§9 manual schema aligned (`sessionId` from `UKIT_SESSION_ID`, field-tolerant reader); §2 module table gains `manifests/platform.full.yaml` + `metrics.js | learning | 232` rows; §12 names the enforcing parity suites; TASK-227/231 criteria + tests updated; parity suites added to §5.

- PLAN_REVIEW: Approved by claude-opus-4-6

## Plan Review Log

### Round 1

Verdict: **Issues Found** (1 spec-correctness bug + 3 clarity/coverage items; fix SPEC before wave 3)

1. **Wrong `created_by` filter value (SPEC §7a, bug).** `migrate.js:78` writes
   `createdBy: 'migration'`; §7a filters `created_by !== 'system-migration'`,
   which matches nothing — migrated v1 records (status `active`,
   `meta.legacyStatus === 'approved'`) will be promoted into
   `## ukit-learned`, likely defeating the filter's intent. Correct the value
   to `'migration'` or state the real intent explicitly.
2. **"Current session" undefined for `memory episode` (SPEC §7b).** Ledgers
   are keyed per session (`execution-ledger.mjs` `sessionIdentity`), but the
   spec names neither a `--session <id>` flag nor env resolution, and the
   hook spec just runs bare `ukit memory episode` — "latest ledger file" can
   pick up a different interleaved session. Specify the resolution order
   (e.g. `--session` arg → `CLAUDE_SESSION_ID`-style env → latest ledger)
   or explicitly accept "latest ledger" semantics.
3. **feedback-manual schema drift (SPEC §3b vs §3c/§9).** §3b reads
   `{ts, text, targetFile?, context?}`; §3c/§9 write
   `{ts, text, targetFile?, sessionId?}` — `context` is never written and
   `sessionId` comes from an unspecified `env`. Align the two schemas and
   name the env var.
4. **Mirror-parity coverage assumption (SPEC §12 / plan §4).** Risks claim
   "parity tests enforce" byte-identical copies for the new
   `session-episode.sh` + `settings.json` SessionEnd block, but the plan's
   test list only covers hook behavior — confirm the existing
   consistency/parity suite actually scans these paths or add a test row.
5. **Module layout table incomplete (SPEC §2, minor).** The `metrics.js`
   row lists only TASK-229 sections; §8b also has TASK-232 add a `learning`
   section to the same file. Add a `metrics.js | learning section | 232`
   row so the file-ownership map stays the source of truth for wave checks.

Notes (verified, no action): same-wave tasks share no target files; deps
227/228→229, 229→232, 230→231 are correct; `proposePatternCandidate`,
`addRecord`, `memoryV2.episodeTtlDays`, audit `requestKey`/`rescueMode`/
`promptFingerprint`/`repeatCount`/`wideningBlocked` fields, and lazy-import
metrics precedent all verified in source; verification commands match runner
conventions (vitest via `yarn test`, `node --test` for `tests/handoff/*.mjs`).

### Round 2

Verdict: **Approved** — all 5 Round-1 findings correctly addressed; no regressions found.

1. §7a now filters `created_by !== 'migration'` — correct literal AND correct
   persisted field name (verified `records.js` `created_by`, `migrate.js:78`
   `createdBy: 'migration'` → persisted `created_by`). TASK-231 test #9 +
   acceptance criterion added. Resolved.
2. §7b specifies `--session` → `UKIT_SESSION_ID` → most-recent ledger with
   dedupe-by-`meta.ledgerKey` safety; `sessionIdentity`/`safeSegment`
   filename scheme verified in `execution-ledger.mjs`; TASK-231 test #10 +
   criterion added. Resolved.
3. §3b/§3c/§9 aligned on `{ts,text,targetFile?,sessionId?}`; `sessionId` =
   `UKIT_SESSION_ID` only; reader explicitly tolerates legacy `context`.
   TASK-227 test #5 + criteria updated. Resolved.
4. §12 names enforcing suites (`templateParity`, `settingsHookCoverage`);
   SPEC §2 gains `manifests/platform.full.yaml` row; PLAN §4/§5 include both
   suites; TASK-231 test #11 covers them. Resolved.
5. §2 module table gains `metrics.js | learning | 232` + `manifests/
   platform.full.yaml` rows; wave ownership stays disjoint. Resolved.

Regressions: none — wave deps (227/228→229, 229→232, 230→231) intact,
`memory.js` serialization correct, verification commands match runner
conventions, TASK-228/229/230 unchanged and consistent.

Advisory (non-blocking): TASK-231's "most-recent `*.json`" fallback should
reuse `isLedgerFilename`/`listLedgerFiles` from TASK-227 so
`gate-crash-counter.json`/journal/quarantine files are excluded — spec is
safe as written since the record shape check would skip them anyway.
