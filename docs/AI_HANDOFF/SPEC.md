# SPEC — C31: Project-Learning / Self-Improvement — phase-1 slice (SI-101..103 + HK-401)

Goal: ship the first, lowest-risk increment of a ukit self-improvement loop —
read the telemetry the system already emits (route-audit + exec-ledger),
join decisions to outcomes, surface a `ukit metrics` roll-up, mine recurring
verification-failure signatures, and close the router→memory-v2 gap so approved
project conventions can actually influence routing. Plus the queued hook fix
HK-401 (TASK-223).

## 0. Locked decisions (confirmed 2026-09-20)

1. **Spec was derived, not received.** The consultant spec
   `docs/UKIT_PROJECT_LEARNING_SELF_IMPROVEMENT_ROADMAP_SPEC.md` does not exist.
   This document is the in-repo substitute, built from
   `docs/research/2026-09-20_self-improvement-surface-audit.md` + direct source
   reads (route-task.mjs, execution-ledger.mjs, src/core/memory/*, cli index).
   Record provenance as "derived"; never pretend the external file was read.
2. **Advisory over behavioral.** Phase 1 adds measurement + read paths only.
   Nothing in this cycle changes routing decisions, gate outcomes, memory
   writes, or user-visible defaults. Self-referential system → conservative.
3. **No new runtime dependencies.** All new code is plain ESM Node (fs/path),
   matching `classifyHang.js` precedent (evidence-only, never throws).
4. **route-task.mjs is standalone.** Shipped mirrors
   (`.claude/ukit/index/route-task.mjs` + `templates/.claude/ukit/index/route-task.mjs`)
   cannot import `src/`; the v2 lane is implemented inline in the standalone
   file and copied byte-identical to the mirror (existing convention).
5. **Memory approval stays human-only.** v2 `records.json` gains no new writer
   this cycle; failure-pattern output is printed/written to a cache artifact,
   not auto-promoted into memory or MEMORY.md.

## 1. Roadmap (derived; phases beyond 1 are documented, NOT this cycle's scope)

| Phase | Theme | Candidate items (from audit §7) | Status |
|---|---|---|---|
| 1 | Close the observability loop | Route-outcome join + `ukit metrics`; router v2-memory lane; failure-pattern mining | **C31 scope** |
| 2 | Feedback capture | Labeled wrong-route events (user correction / re-route / rescue); skill trigger-accuracy roll-up; per-lane retriever contribution stats | future |
| 3 | Promotion lanes | Repeated failure signatures → pending pattern candidates (`ukit memory propose`); approved `project_rule`/`procedure` records → MEMORY.md entries; episode auto-write at session end | future |
| 4 | Tuning loop | Retriever lane-weight tuning from measured outcomes; contract/escalation threshold tuning; `learning.*` config namespace | future |

## 2. Module layout (all paths relative to repo root)

| File | Purpose | Status |
|---|---|---|
| `.claude/ukit/index/route-task.mjs` + `templates/.claude/ukit/index/route-task.mjs` | `listMemoryItems` v2 lane + `record` snippet branch + fingerprint bump (§3) | MODIFIED (identical) |
| `src/diagnostics/routeOutcomes.js` | `collectRouteOutcomes(projectRoot)` — join route-audit ↔ exec-ledger (§4) | NEW |
| `src/diagnostics/failurePatterns.js` | `mineFailurePatterns(projectRoot)` — recurring verification-failure signatures (§5) | NEW |
| `src/cli/commands/metrics.js` | `runMetrics({projectRoot, argv})` — human + `--json` roll-up (§6) | NEW |
| `src/cli/index.js` | `metrics` command dispatch + help line (§6) | MODIFIED |
| `.ukit/storage/cache/failure-patterns.json` | Last mining result artifact (§5) | NEW (runtime artifact) |
| Hook files per TASK-223 | HK-401 ask/deny emit contract (§7) | MODIFIED (task file owns spec) |

## 3. FR-001 — Router v2 memory lane (TASK-224, SI-101)

`listMemoryItems` (~route-task.mjs:3962, both copies) currently reads only
`.ukit/storage/memory/{user.json,projects/,sessions/}` — v1 dirs that are
empty in every real install. Extend it to also read
`.ukit/storage/memory/v2/records.json`:

- Read `records.json` defensively (`{schemaVersion:2, records:[]}`); missing/
  malformed/throwing → `[]`, never fails the route (existing error-swallowing
  discipline at the call site).
- Keep records where `status === 'active'` and (`valid_until == null` or
  `valid_until > Date.now()`); scope filter applied later in
  `buildPreviousContextSnapshot`: record counts for the project when
  `scope === 'repo'` or `record.project_id === projectId` (null/absent
  `project_id` treated as repo-wide).
- Map each qualifying record to an item `{id: 'record:'+record.id,
  type: 'record', content: {recordType: record.type, text: record.text,
  projectId: record.project_id, updatedAt: record.created_at}}` so existing
  `scoreMemoryItem`/`getMemoryTimestamp`/`buildMemorySegments` keep working.
- Add a `type === 'record'` branch to `buildPreviousContextSnippet`:
  `[<recordType>] <text truncated to ~120 chars>`.
- Bump fingerprint key `'route-memory-v1'` → `'route-memory-v2'` (selectedIds
  shape changes; stale fingerprints must not collide).
- Cap: at most 20 v2 records enter the candidate pool (sorted by `created_at`
  desc) so a large store can't blow the snippet budget.
- Mirror parity: after editing the working copy, copy it byte-identical to
  `templates/.claude/ukit/index/route-task.mjs` (or apply the identical patch);
  parity/consistency tests enforce this.

## 4. FR-002 — Route-outcome join (TASK-225, SI-102)

New `src/diagnostics/routeOutcomes.js`:

```js
export async function collectRouteOutcomes(projectRoot, { limitLedgers = 500 } = {})
// → {
//   generatedAt, ledgersScanned, auditRowsScanned, joined, unmatchedAudit,
//   unmatchedLedger,
//   byMode: { <executionMode>: { routes, joined, writeOk, writeFail,
//            verifyAttempted, verifyOk, verifyFail, rescue, stalled } },
//   byTaskType: { ... same shape keyed by taskType },
//   joinCoverage: joined / max(1, auditRowsScanned)
// }
```

- Reads `.ukit/storage/cache/route-audit.json` (`entries[]`, newest-first
  array) and every `*.json` in `.ukit/storage/cache/exec-ledger/`
  (bounded: `limitLedgers` newest by mtime; skip `gate-crash-counter.json`,
  `*.journal*`, `*.quarantine*` — non-ledger siblings).
- Join key: `ledger.requestKey === auditEntry.requestKey`. Both sides stamp
  `requestKey` (`route-v3:*`); promptKey/promptFingerprint formats differ and
  are NOT a join key — unmatched rows are reported as coverage, not hidden.
- Outcome per joined row: `writeOk = ledger.writeSucceeded`,
  `verifyOk = ledger.verificationSucceeded`,
  `verifyFail = ledger.verificationFailed`,
  `rescue = auditEntry.rescueMode != null`,
  `stalled = (auditEntry.repeatCount ?? 0) >= 2 && !ledger.writeSucceeded`.
- Missing mode/taskType → bucket `'(unclassified)'`.
- Never throws: unreadable/malformed inputs → zeroed result with
  `error: <msg>` field; empty dirs → `ledgersScanned: 0` result.

## 5. FR-003 — Failure-pattern mining (TASK-226, SI-103)

New `src/diagnostics/failurePatterns.js`:

```js
export async function mineFailurePatterns(projectRoot,
  { limitLedgers = 500, minCount = 2 } = {})
// → {
//   generatedAt, ledgersScanned, ledgersWithFailures,
//   patterns: [ { signature, count, sessions: <distinct sessionIds>,
//                 commands: [<up to 3 examples>], files: [<up to 3>] } ]
// }
```

- Scans the same exec-ledger dir (same bound + sibling exclusions as §4).
- A failure event = a receipt with `success === false` and
  `kind === 'verify'`/verification-ish kinds, or `verificationFailed === true`
  on a ledger with `receipts[].command` present. Signature =
  normalized command head (first two whitespace tokens, lowercased, paths/
  numbers collapsed to `<arg>`) — deterministic, no fuzz.
- Group by signature; keep `count >= minCount`; sort by count desc, cap 10.
- Sessions = distinct `ledger.sessionId` contributing to the signature —
  a signature seen only in one session is still reported (count ranks it).
- Writes `.ukit/storage/cache/failure-patterns.json` (atomic write pattern:
  tmp + rename) as the last-result artifact; write failure is non-fatal.
- Advisory only: result is printed and persisted; nothing auto-proposes to
  memory in phase 1 (phase 3 lane per §1).

## 6. FR-004 — `ukit metrics` command (TASK-225, SI-102)

New `src/cli/commands/metrics.js` + dispatch in `src/cli/index.js`:

- `ukit metrics` → human-readable roll-up:
  - Route outcome section (from §4): per-mode join rate, write/verify success,
    rescue/stalled counts; plus overall `joinCoverage`.
  - Failure-pattern section: lazily `await import('../diagnostics/failurePatterns.js')`;
    if module/function absent (landed mid-flight) print `failure-patterns: n/a`
    — same degrade contract as `storeV2Loader.js`.
  - Memory section: v2 record count by status (read records.json directly,
    defensive) — one line.
- `ukit metrics --json` → machine JSON of the full roll-up object.
- `ukit metrics --help` → usage. Unknown flags → error exit 1.
- Never exits non-zero on missing telemetry; empty state prints zeroed tables.

## 7. FR-005 — HK-401 ask-decision contract (TASK-223)

Spec lives in `docs/AI_HANDOFF/tasks/TASK-223.md` (root cause verified
2026-09-19; fix plan steps 1-6 there are authoritative). Summary: emit
`permissionDecision:"ask"` JSON on stdout must exit `0` under direct Claude
Code invocation (marker `UKIT_HOOK_CHAIN_RUNNER` unset) and keep `exit 2`
under the omp chain (marker set); all emit sites migrate to a centralized
`ukit_emit_permission_decision` helper in `hook-input.sh`; mirrors under
`templates/.claude/` updated identically.

## 8. Join keys + data schemas (contract for all tasks)

- `route-audit.json` entry: `{ts, source, requestKey, adapter,
  promptFingerprint, targetFile, taskType, executionMode, competingMode,
  competingScoreGap, candidateModes[{mode,score}], nextActionType,
  nextMilestone, repeatCount, rescueMode, wideningBlocked}`.
- exec-ledger file `<sessionKey>.json`: `{version, sessionKey, sessionId,
  harness, requestKey, promptKey, routeFingerprint, sourceSucceeded,
  sourceFiles[], writeAttempted, writeSucceeded, verificationAttempted,
  verificationSucceeded, verificationFailed, receipts[{ts, kind, success,
  toolName, toolUseId, file|command}]}`.
- v2 record: `{id: 'mem_[0-9a-f]{12}', type:
  'project_rule|derived_fact|episode|procedure', scope:
  'repo|branch|task|session|user', text, provenance?, source_fingerprint?,
  confidence 0..1, created_by, created_at, valid_until?, status:
  'active|stale|contradicted|archived', project_id?, meta{}}`.

## 9. Non-goals (this cycle)

- No routing-behavior changes from metrics (no auto-tuning, no weight edits).
- No memory writes / auto-promotion / auto-episode.
- No changes to `retriever.js` lane weights or `orchestration.contracts`.
- No new `learning.*` config keys (phase 4 decides the namespace).
- No changes to `ukit memory` subcommands or `skill:audit`.

## 10. Interfaces between tasks

- TASK-225 produces `collectRouteOutcomes` (§4) and the `metrics` dispatch;
  TASK-226 produces `mineFailurePatterns` (§5) consumed by metrics via lazy
  import — the interface is the function signature + return shape above.
- TASK-224 produces no consumable for other tasks (pure runtime-lane change).
- TASK-223 produces no consumable; independent.

## 11. Risks

- **requestKey re-keying** (router re-keys per tool call) → low join coverage
  is expected; report it, don't force a weaker key. Phase 2 can add a
  stable request identity if coverage proves too low to be useful.
- **Mirror drift** on route-task.mjs → must copy byte-identical; enforced by
  `tests/consistency/cliAndMirrorSafety.test.js` + packageArtifact tests.
- **Telemetry dirs absent** on fresh installs → all collectors return zeroed
  results; `ukit metrics` must still exit 0.
- **Self-reference**: mining runs over this repo's own ledgers; results are
  advisory and must not feed routing in-cycle (§0.2).

## 12. File-layout/test convention

- `src/diagnostics/*.test` → `tests/core/` (classifyHang precedent:
  `tests/core/diagnostics.test.js`).
- `src/cli/commands/metrics.js` → `tests/cli/metricsCommand.test.js`
  (memoryCommand/statusCommand precedent).
- route-task lane → `tests/handoff/cycle31/route-memory-v2.test.mjs`
  (spawn/import the standalone `.mjs`; cycleN convention).

## 13. Verification strategy

Per-task TDD RED→GREEN per RULES; per-task narrowed vitest selection +
wave-boundary full `yarn test`. `ukit metrics` additionally smoke-verified
against this repo's live `.ukit/storage/` (real audit+ledger data exists).

## 14. Rollback

All new files are additive; reverting a wave = `git revert` the wave commit.
TASK-224's lane is backward-compatible (v1 dirs still read; empty v2 store →
identical output to today modulo fingerprint key).
