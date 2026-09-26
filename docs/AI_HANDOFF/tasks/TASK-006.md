# TASK-006 — Ingestion lane: stored telemetry → adapted records → recorder

- Status: `pending_review`
- Size: `L`
- Wave: `3`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3 collect-don't-emit
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR06, §6 Integration, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`adapters/ingest.js` collects already-stored telemetry from `.ukit/storage/`
sources — `cache/hook-latency/*.jsonl` rows (hookTelemetryAdapter),
route/exec ledger via `collectRouteOutcomes` (routeAdapter), decision
receipts (decisionAdapter), context items (contextAdapter) — adapts each
through its existing C54 adapter and emits through a supplied recorder,
deadline-bounded, with per-source coverage. `feedback-manual.jsonl` is
deliberately NOT read here — TASK-013 emits `outcome.observed` at
write-time; ingesting the file would double-count the same event.

## Target Files
- `src/core/observability/adapters/ingest.js` — NEW: `ingestStoredTelemetry({projectRoot,recorder,deadlineMs?,sources?}) → Promise<{ok,status:'complete'|'partial'|'degraded',coverage:{hook_latency:{read,emitted,rejected},routes:{...},decisions:{...},context:{...}},last_cursors}>`. Per-source cursor file `.ukit/storage/observability/ingest-cursors.json` so repeated collects emit only new rows.

- 2026-09-26T11:45:00+07:00 · milestone: RED+GREEN · last-green: ingest.test.js 9/9 pass; adapters+observerAdapter 23/23 green; full observability suite 485/487 (2 rollout.test.js env failures — spawned `yarn vitest`/`docs:render:check`, verifying pre-existing on base) · files: src/core/observability/adapters/ingest.js, tests/core/observability/ingest.test.js · drift: route row-join implemented inside ingest.js (collectRouteOutcomes returns aggregates only — no row export exists; join mirrors its discipline); decision source mapped from memory/rollout-receipts.jsonl; context source mapped from cache/retriever-lanes.jsonl mergedPaths — no dedicated context-item artifact exists on disk

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | seed each source → collect emits N records with matching semantic names | coverage.read==fixture rows; emitted>0; record fields per adapter contract | seeded .ukit/storage tmp root |
| 2 | edge-empty | no storage dirs | `{status:'complete',coverage all-zero}` no throw | empty tmp root |
| 3 | edge-deadline | slow source past deadlineMs | `status:'partial'`; completed sources counted | stubbed slow reader |
| 4 | unit | second collect after first | zero re-emitted (cursor advanced); new rows only on delta append | two-round fixture |
| 5 | edge-corrupt | malformed JSONL line in hook-latency | rejected count +1; line skipped; collect continues | bad line mid-file |
| 6 | unit | recorder stage off | emitted=0 everywhere; read counts honest; degrade noted | off config recorder |

## Test Files

- `tests/core/observability/ingest.test.js` — NEW.

## Verification Commands

```bash
npx vitest run tests/core/observability/ingest.test.js tests/core/observability/adapters.test.js tests/core/observability/observerAdapter.test.js
npx vitest run tests/core/observability
```

## Acceptance Criteria

- [ ] All Test Cases PASS; suite green.
- [ ] Cursor advance is atomic (temp-rename); failed collect leaves cursor at last good position.
- [ ] No `.mjs` mirror file touched; ingest reads only `.ukit/storage/`.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — adapters and `collectRouteOutcomes` already exist in-tree.

## Interfaces
- Consumes: `adaptHookTelemetryEvent(event,ctx)`, `adaptRouteOutcomes(rows,opts)`, `adaptDecisionReceipts(receipts,opts)`, `adaptContextItems(items,opts)` (adapters/*), `collectRouteOutcomes(projectRoot,{limitLedgers})` (src/diagnostics/routeOutcomes.js), recorder `emit(record)`.
- Produces: `ingestStoredTelemetry(...)` + cursor file format — consumed by TASK-009 `ukit telemetry collect` and TASK-012 refresh scheduling.

---

## Discussion

Hook rows live at `.ukit/storage/cache/hook-latency/<session>.jsonl` (verified hook-telemetry.mjs:93). Cursor keyed per source+file offset; store as plain JSON — segments stay canonical telemetry, cursor is derived state (rebuildable by re-reading full files if lost — duplicates acceptable on cursor loss, note in coverage). Feedback dedup rule (Round-2 review): TASK-013 owns the `feedback-manual.jsonl`→`outcome.observed` path at write-time — ingest must NOT emit `outcome.observed` from that file; no `feedback` coverage key, no feedback adapter claimed (none exists).

### 2026-09-26 · executor · devin/swe-2 (single-model host, override per PLAN.md)

Source-mapping decisions where the spec left the on-disk artifact unnamed
(recorded here per executor contract — ingest is the file→adapter boundary,
so mapping lives inside adapters/ingest.js and touches no owner module):

1. **routes**: `collectRouteOutcomes` returns aggregate buckets only — it
   has no row export to adapt. ingest.js reimplements the identical join
   discipline (route-audit entries × exec-ledger docs on requestKey,
   mtime-desc via shared `listLedgerFiles`) at row granularity and feeds
   `{audit, ledger}` pairs to `adaptRouteOutcomes`. Audit-only rows emit
   `execution.started` (adapter rule); ledger-only rows emit with an
   empty audit. The dedup key embeds ledger presence so a ledger arriving
   after its audit re-emits as the completed row.
2. **decisions**: decision-plane receipts (src/decision/shadow.js,
   preflight.js) are returned in-memory only — nothing persists them.
   The single stored receipt artifact is
   `.ukit/storage/memory/rollout-receipts.jsonl`
   (memoryFlags.appendRolloutReceipt, RECEIPT_FIELDS whitelist:
   `{ts, plane, stage, outcome, code, latencyBand}`). ingest maps
   plane→experiment, outcome→outcomeClass, code→fallbackCode,
   latencyBand→latencyClass onto the decisionAdapter input shape.
3. **context**: no dedicated context-item artifact exists under
   `.ukit/storage/`. `.ukit/storage/cache/retriever-lanes.jsonl` (one
   event per retrieval; `mergedPaths` = items that entered the episode)
   is the closest honest provenance: each merged path becomes an
   injected context item (`kind:'retrieval'`, `referenced:false` —
   nothing on disk observes a later reference, so the adapter's
   `potentially_unused` evaluator caveat applies deliberately).
4. **cursor**: `.ukit/storage/observability/ingest-cursors.json`,
   tmp+rename atomic. JSONL sources keep byte offsets (rotation/shrink
   resets to 0 → bounded re-emit); routes keep a 4096-entry FIFO seen-set
   of join keys. Malformed lines are permanent rejects — cursor advances
   past them. Recorder drops (stage-off, sampled) count as `rejected`
   with the recorder's typed reason surfaced on coverage; the cursor
   still advances (the drop is counted in recorder health).
5. `feedback-manual.jsonl` NOT read (TASK-013 owns outcome.observed at
   write-time) — per Round-2 review, no `feedback` coverage key.

---

## Executor Report

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:task (ExecTask006, worktree .worktrees/task-006)

RED_OUTPUT (first run, before implementation existed):

```text
 FAIL  tests/core/observability/ingest.test.js [ ingest.test.js ]
Error: Failed to load url ../../../src/core/observability/adapters/ingest.js
(resolved id: ../../../src/core/observability/adapters/ingest.js)
in tests/core/observability/ingest.test.js. Does the file exist?
 Test Files  1 failed (1) · Tests  no tests
```

Implementation: `src/core/observability/adapters/ingest.js` — four sources
under `.ukit/storage/` adapted through the C54 adapters into a supplied
recorder, deadline-bounded (`deadlineMs` + injectable `now`), per-source
coverage `{read,emitted,rejected,skipped,reason?}`, atomic tmp+rename
cursor at `.ukit/storage/observability/ingest-cursors.json`. Source→file
mapping recorded in Discussion above (routes row-join, rollout-receipts
decision mapping, retriever-lanes context items — spec left artifacts
unnamed; `feedback-manual.jsonl` deliberately unread).

Verification Output (fresh this turn):

```text
$ npx vitest run tests/core/observability/ingest.test.js \
    tests/core/observability/adapters.test.js \
    tests/core/observability/observerAdapter.test.js
 ✓ tests/core/observability/adapters.test.js (9 tests) 19ms
 ✓ tests/core/observability/ingest.test.js (9 tests) 48ms
 ✓ tests/core/observability/observerAdapter.test.js (5 tests) 354ms
 Test Files  3 passed (3) · Tests  23 passed (23)

$ npx vitest run tests/core/observability
 Test Files  1 failed | 23 passed (24)
 Tests  2 failed | 485 passed (487)
   × rollout — security gates independent > recorder+projector
     force-enabled with writer failure → "error Command "vitest" not found"
   × rollout — version + artifact + docs parity → docs:render:check exit 1
```

The 2 rollout.test.js failures are PRE-EXISTING ENVIRONMENTAL failures of
the worktree, unrelated to this change:
- `yarn vitest` → "Command vitest not found": worktree `node_modules` is
  a 3-entry stub; vitest only resolves in the main checkout (any spawned
  sub-suite fails there, including in sibling worktrees).
- `yarn docs:render:check` → DRIFT CLAUDE.md/AGENTS.md: those generated
  root files exist only in the main checkout (local artifacts, not
  tracked into worktrees); same command PASSES on the base commit
  `87b6cb98` in the main checkout (`Done in 0.23s`).
  Neither failure touches ingest/adapters/recorder code paths.

Status: DONE

FILES_CHANGED:
- src/core/observability/adapters/ingest.js (NEW — ingestStoredTelemetry)
- tests/core/observability/ingest.test.js (NEW — 9 tests, all spec rows covered)
- docs/AI_HANDOFF/tasks/TASK-006.md (Progress + Discussion + this report)

TESTS_ADDED: ingest.test.js — seeded-collect, model-ledger join,
edge-empty, edge-deadline (+cursor-not-advanced replay), cursor second-
pass dedup + delta emit, cold-process cursor read, edge-corrupt mid-file
JSONL + malformed route-audit degrade, edge stage-off honest zeros.

ACCEPTANCE:
- [x] All 6 Test Cases PASS; observability suite green except 2
      pre-existing environmental rollout failures (documented above).
- [x] Cursor advance atomic via tmp+rename (`saveCursors`); a failed
      write keeps the last good cursor — re-read produces bounded
      duplicates, never lost rows (asserted by deadline→replay test).
- [x] No `.mjs` mirror touched; ingest reads only `.ukit/storage/`.
- [ ] Reviewer verdict — pending review.

NOTE: milestone commit on handoff/task-006 (`823b4c52`); no push.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).

## Reviewer Verdict

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: devin/swe-2 (same-model override flagged, proceeded per PLAN.md Model-Tier Guard Override)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: npx vitest run tests/core/observability/ingest.test.js tests/core/observability/adapters.test.js tests/core/observability/observerAdapter.test.js
  result: 23 pass / 0 fail (3 files); wider npx vitest run tests/core/observability → 558 pass / 1 fail — failure is rollout 'version+artifact+docs parity' caused by dead-docs orphan docs/OBSERVABILITY.md (added by TASK-017, commit 5eb0da5f), unrelated to this diff — orchestrator must route to that task
TEST_PLAN_COVERAGE: all-followed — all 6 spec rows tested with real assertions plus 3 extra (model.* emit, cold-process cursor read, malformed audit degrade); RED_OUTPUT is real vitest resolution failure output
FINDINGS:
  critical: none
  important:
    - file: src/core/observability/adapters/ingest.js:216 — routes dedup key 'a|ts|requestKey|hasLedger' is blind to in-place ledger mutation. execution-ledger.mjs recordLedgerEvent mutates the doc incrementally; a collect that runs mid-session (TASK-012 scheduled refresh) emits the current state, then late mutations (verificationFailed flip, added ledger.model block, extra receipts) produce the identical key and are permanently never re-emitted — final execution state is lost and model.* may never emit. Expected: embed a ledger fingerprint in both dedup keys (ledger.updatedAt or a stable digest over the outcome-relevant fields) so mutations re-emit; add a regression test mutating a seeded ledger doc and asserting a second collect re-emits the corrected record.
    - file: src/core/observability/adapters/ingest.js:234 — ledger-only dedup key 'l|name|requestKey' has the same mutation-blindness; fix with the same fingerprint.
  minor:
    - file: src/core/observability/adapters/ingest.js:170 — cursor entry stores {offset,size} but size is never read (offset is validated against stat.size directly); keep only if a future rotation heuristic needs it, else drop the dead field.
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: Targeted suite re-ran green (23/23). The single observability-suite failure is a dead-docs orphan (docs/OBSERVABILITY.md) landed by sibling TASK-017 — wave-boundary owner, not this task.
