# TASK-006 — Ingestion lane: stored telemetry → adapted records → recorder

- Status: `ready`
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

## Progress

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

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
