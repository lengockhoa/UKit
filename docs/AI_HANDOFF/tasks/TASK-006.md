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

---

## Progress

- 2026-09-26T17:52:30+07:00 · milestone: fix-round-1 dedup fingerprint · last-green: ingest.test.js 11/11 pass (2 new regressions RED-confirmed on pre-fix keys); targeted trio 25/25; observability suite 559/561 (same 2 pre-existing env rollout failures) · files: src/core/observability/adapters/ingest.js, tests/core/observability/ingest.test.js, docs/AI_HANDOFF/tasks/TASK-006.md · drift: none

---

## Executor Report (fix round 1)

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:task (FixT006, worktree .worktrees/task-006-fix1)

C81 finding fixed: the route dedup keys at ingest.js (audit-side and
ledger-side) were blind to in-place ledger mutation — execution-ledger.mjs
rewrites the same doc file as the run progresses (bumps `updatedAt`,
appends receipts), so a mutated ledger produced the identical key and was
silently deduped, losing the newer outcome record.

Fix: `ledgerFingerprint(doc)` = `<updatedAt|0>:<sha1-12 of stabilized doc>`
is embedded in BOTH keys — `a|ts|requestKey|<fp>` and
`l|name|requestKey|<fp>`. `stableValue` sorts object keys so a key-order
rewrite cannot masquerade as a mutation; the doc digest covers mutations
that keep an identical `updatedAt` (same-millisecond writes, hand edits).

RED confirmed in-turn: stash of ingest.js against the 2 new tests →
2 failed (`coverage.routes.read` stayed 0 — the mutated row deduped);
unstash → 11/11 pass.

Verification Output (fresh this turn):

```text
$ npx vitest run tests/core/observability/ingest.test.js \
    tests/core/observability/adapters.test.js \
    tests/core/observability/observerAdapter.test.js
 ✓ adapters.test.js (9) · ingest.test.js (11) · observerAdapter.test.js (5)
 Test Files  3 passed (3) · Tests  25 passed (25)

$ npx vitest run tests/core/observability
 Test Files  1 failed | 30 passed (31)
 Tests  2 failed | 559 passed (561)
```

The 2 rollout.test.js failures are the same PRE-EXISTING environmental
worktree failures documented in the first Executor Report (`yarn vitest`
unresolvable in the 3-entry stub node_modules; `docs:render:check` drift
on worktree-local generated root files). Untouched by this change.

Status: DONE

FILES_CHANGED:
- src/core/observability/adapters/ingest.js (crypto import; stableValue +
  ledgerFingerprint helpers; both route dedup keys now carry the
  fingerprint; comment updated)
- tests/core/observability/ingest.test.js (+2 regression tests)
- docs/AI_HANDOFF/tasks/TASK-006.md (this report + Progress entry)

TESTS_ADDED (regression per critical):
- ingest.test.js › cursor › 'an in-place ledger mutation re-emits the
  joined route row' — same file+requestKey, updatedAt bumped, outcome
  flips to execution.failed; asserts re-read, re-emit, newest payload.
- ingest.test.js › cursor › 'a ledger mutation that keeps updatedAt
  still re-emits (digest catches it)' — same stamp, changed outcome
  field; asserts the digest half of the fingerprint still invalidates.

ACCEPTANCE:
- [x] All Test Cases PASS; suite state unchanged except the same 2
      pre-existing environmental rollout failures.
- [x] Cursor advance still atomic (untouched); mutation path produces
      bounded duplicates on cursor loss, never lost rows.
- [x] No `.mjs` mirror touched; ingest still reads only `.ukit/storage/`.
- [ ] Reviewer verdict — pending re-review.

NOTE: milestone commit on handoff/task-006-fix1; no push.

## Reviewer Verdict (fix round 1)

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (same — human-approved single-model host override per PLAN.md / task file C52-C79)
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: npx vitest run tests/core/observability/ingest.test.js tests/core/observability/adapters.test.js tests/core/observability/observerAdapter.test.js
  result: 25 pass / 0 fail (ingest 11/11 incl. 2 new fingerprint regressions)
  command: npx vitest run tests/core/observability
  result: 568 pass / 1 fail — rollout.test.js 'version + artifact + docs parity' (release:verify spawn chain; docs:render:check re-run standalone passes 0.23s; environmental, pre-existing, no ingest path touched)
TEST_PLAN_COVERAGE: all-followed — C81 fixed: ledgerFingerprint (updatedAt + sha1-12 of key-sorted doc) embedded in both dedup keys at ingest.js:273,281; mutation/replay tests assert re-emit with newest payload (execution.failed)
FINDINGS:
  critical: none
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: approved
NOTES: stableValue sort prevents key-order rewrites masquerading as mutation; unmatched l| key also fingerprints so a mutating ledger-only row re-emits correctly.
