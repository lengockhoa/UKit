# TASK-002 — Route-audit schema gap + ring-buffer spill (BL-003 + BL-004)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-001, FR-002, §7 (RouteAuditEntry), §14 (spill-over-cap default)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit rows stop starving the joins: `buildRouteAuditEntry` emits `skillIds` (≤8, from
resolved `activeSkills`) + `routeFingerprint` (ledger's normalized intent+scope hash),
and the 40-entry ring stops silently evicting rows — evicted entries spill to
`.ukit/storage/cache/route-audit.segments.jsonl` which `collectRouteOutcomes` /
`collectSkillAccuracy` read back with `requestKey` dedupe. Join coverage ≥60% on fresh
routed keys; `skill-accuracy.json` `joined ≥ 1` after ≥5 routed tasks.

## Target Files
- `template_project/.claude/hooks/skill-router.sh` (+ installed `.claude/` mirror via
  `node scripts/install/sync-installed-mirror.mjs`) — `buildRouteAuditEntry` (:2406) gains
  `skillIds`, `routeFingerprint`; `mergeEntries` (:2565-2578) spills evicted entries to
  the segments sidecar instead of dropping them.
- `template_project/.claude/ukit/index/route-task.mjs` (+ `.claude/` mirror) — emit the
  same `routeFingerprint` semantics on the helper path / align audit-writer fields so
  helper-path rows carry identical key fields (GTA parity).
- `src/diagnostics/routeOutcomes.js` + `src/diagnostics/skillAccuracy.js` — read ring +
  segments (`route-audit.segments.jsonl`) with `requestKey` dedupe; `auditRowsScanned`
  counts both; `skillIdsOf`/`MAX_SKILL_IDS = 8` contract unchanged.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | audit row carries `skillIds` + `routeFingerprint` | RED before: fields absent → `skillIdsOf` returns `[]` → `joined:0`. GREEN: row carries ≤8 ids + fingerprint, `collectSkillAccuracy` `joined ≥1` | seeded route state with `activeSkills` + matching ledger `requestKey` |
| 2 | regression | ring eviction no longer loses join keys | RED before: seed >40 audits + ledgers → older keys unmatched. GREEN: spilled rows join via segments; `joinCoverage ≥ 0.60` on seeded keys | 45 audit entries, 200-cap ledger set |
| 3 | edge (boundary) | exactly 40 → 41 entries transition | the 41st write leaves ring at cap and exactly one row in segments file; dedupe keeps newest | pre-filled ring at 40 |
| 4 | edge (malformed input) | segments file with corrupt/blank lines | `parseSidecar`-style skip: malformed lines ignored, valid rows still join | hand-crafted `.jsonl` with 2 corrupt + 3 valid lines |
| 5 | edge (concurrency) | 16 concurrent appends | zero lost entries (existing sidecar+lock protocol covers spill path too) | concurrent writer fixture per existing lock tests |

## Test Files

- `tests/hooks/routeAuditSchema.test.js` (new) — cases 1, 3, 4, 5.
- `tests/core/skillAccuracy.test.js` — extend for segment-aware join (case 1 GREEN).
- `tests/core/routeOutcomes.test.js` — extend for spill join + coverage (case 2).

## Verification Commands

```bash
yarn test tests/hooks/routeAuditSchema.test.js tests/core/skillAccuracy.test.js tests/core/routeOutcomes.test.js tests/core/observability/outcomes.test.js
node scripts/install/sync-installed-mirror.mjs --check
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED output pasted in Executor Report).
- [ ] `mergeEntries` never silently drops: every evicted entry lands in
      `.ukit/storage/cache/route-audit.segments.jsonl` before eviction.
- [ ] `node bin/ukit metrics --json` join path reads ring + segments (verified via unit
      test, not a live session — live ≥5-task confirmation is the cycle GO gate).
- [ ] Old audit rows without new fields tolerated (no crash, unmatched as today).
- [ ] `sync-installed-mirror --check` reports no drift on touched files.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `entryDedupeKey`/`parseSidecarLines`/`withStateLock` protocols already in
  `skill-router.sh`; `listLedgerFiles` in `src/diagnostics/ledgerFiles.js`.
- Produces: audit row fields `skillIds: string[]`, `routeFingerprint: string`,
  segments file `route-audit.segments.jsonl` (JSONL, same row shape as ring entries) —
  consumed unchanged by TASK-005 emitters and cycle-level `ukit metrics` checks.

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
BL-003 + BL-004 merged: both edit `buildRouteAuditEntry`/`mergeEntries` in the same file;
splitting would force a wave chain for two adjacent hunks. Spill-over-cap chosen per
SPEC §14 (keeps the 40-row fast read). `routeFingerprint` = the ledger's normalized
intent+scope hash (TM §3: 71 distinct already in ledgers) — implement via the same
`stableMachineDigest` helper used for `promptFingerprint`, keyed on the normalized
signal text the ledger uses.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).

---
