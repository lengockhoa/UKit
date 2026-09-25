# PLAN — C69 decision-first-runtime G7 (DR-10 replay/operational delivery, final)

## 1. Intent and scope

Deliver the final gate G7 on top of the shipped G1–G6 runtime
(`src/core/agentRuntime/` 15 modules, `src/decision/runtime*`, 9 pinned
`decisionRuntime.*` flags all `off`, main @ `f0d52fad`, package 3.0.8):
an explainable trace/replay viewer (`renderOperationTimeline`,
`replayOperation`), a privacy-sanitized runtime support-bundle projector
(`buildRuntimeSupportRecords` through `sanitizeForSupport`), an honest
recovery/replay-limits document, install/update path verification, and
release readiness (evidence-only; **prepare-only default, C62
convention** — npm parity required only if the approval chain authorizes
a bump). omp-scoped per `inventory/g0-verdict.md`. Non-goals: none —
final gate (SPEC §3); standing runtime invariants still bind (no
host-loop takeover, no side-effect replay, no SQLite, no fabricated
costs).

## 2. Approach and file ownership

New modules under `src/core/agentRuntime/` beside G1–G6 files:

- `diagnostics.js` — pure readers `renderOperationTimeline(dir,
  operationId, opts)` and `replayOperation(dir, operationId, opts)` over
  `readJournal`/`deriveOperationState` (eventStore.js:179/217) +
  `validateTransition`/`isTerminal` (contract.js:78). `summary` strings
  assembled from eventType + enumerated code fields — never copied from
  `safePayload` text. `replayOperation` is read-only: returns frozen
  `ReplayResult`, writes nothing, spawns nothing (SPEC §4).
- `runtimeSupport.js` — `buildRuntimeSupportRecords(dir, opts)`:
  per-operation bounded records (terminal state, event counts,
  recovery/error codes, durationMs, artifact digests), each passed
  through `sanitizeForSupport` — drop-and-count on failure, never repair
  (projector.js:290-293 convention); bundle-local pseudonymization of
  operationIds (salted sha256, projector.js:32-34 convention).
- `runtimeConfig.js` — add one pinned key `decisionRuntime.diagnostics`
  (stage `off` default) in the existing per-key validation loop
  (runtimeConfig.js:777-790); absent/malformed → `off`, zero writes.
- `docs/decision-runtime-replay.md` — operator doc: render usage,
  bundle contents/exclusions, and SPEC §7 limits verbatim incl. the
  "cannot reconstruct" items.
- `inventory/g7-install-verify.md` + `inventory/g7-release-readiness.md`
  — recorded command output: `yarn test:artifact`, `npm pack --dry-run
  --json` file-list check for all 17 agentRuntime files,
  `verify-release.mjs`, `docs:render:check`, packageVersion test.

## 3. Waves (≤2 parallel)

| Wave | Tasks | Ownership |
|---|---|---|
| W1 | TASK-001 (`diagnostics.js` + tests) + TASK-002 (`runtimeSupport.js` + tests) | Disjoint new modules + test files, parallel-safe |
| W2 | TASK-003 (flag wiring `decisionRuntime.diagnostics` + flag-off test + `docs/decision-runtime-replay.md`) + TASK-004 (install/update verification + release readiness evidence docs) | TASK-003 owns `src/core/runtimeConfig.js` diff + `tests/core/agentRuntime/flagOffG7.test.js` + docs file; TASK-004 owns `inventory/g7-*.md` (+ CHANGELOG draft only if warranted) — disjoint |

W2 ordering: TASK-003 imports nothing from W1 except asserting the
modules exist for flag-wiring documentation; may land after W1 to let
the flag-off test enumerate the real files. TASK-004 runs the pack/parity
commands after W1+TASK-003 merge so the dry-run file list covers the
final tree.

## 4. Test plan (TDD)

Each task: ≥1 happy + ≥2 distinct edges, named test files, RED→GREEN
with real `RED_OUTPUT`. Location `tests/core/agentRuntime/` (G1–G6
convention). Full `yarn test` at wave boundary. Lint/typecheck: N/A (no
scripts). No real sleeps >50 ms; journal fixtures are synthetic tmpdir
JSONL written per test; deterministic — no live supervisor run needed.

G7 fault matrix (SPEC §7): truncated journal tail → `journalTruncated:
true`, last good seq preserved; missing journal → typed
`DiagnosticsError('journal_missing')`; non-replayable boundary
(external input, `recovery_required`, `start_unconfirmed`) →
`replayable:'partial'` + typed `gaps[]`, never inferred state; secret-
shaped/oversize `safePayload` → zero leak into summary/records (dropped +
counted); replay is read-only → dir mtime/hash unchanged, zero spawn;
malformed/absent flag → `off`; two renders byte-identical.

## 5. Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/diagnostics.test.js tests/core/agentRuntime/runtimeSupport.test.js
yarn vitest run tests/core/agentRuntime/flagOffG7.test.js
yarn test                                                # wave boundary
yarn test:artifact && npm pack --dry-run --json           # install/update parity evidence
node scripts/release/verify-release.mjs                   # release readiness (evidence-only)
yarn docs:render:check
git diff --check
```

## 6. Acceptance Criteria

- SPEC §2 G7-FR01–07 all satisfied and test-covered.
- `decisionRuntime.diagnostics` `off` default; malformed → `off`; zero
  new writes under `.ukit/storage/agent-runtime/` when `off` or idle.
- Replay proven read-only (no writes/spawns); support records proven
  leak-free through `sanitizeForSupport` (drop-and-count, never repair).
- `docs/decision-runtime-replay.md` carries every §7 "cannot" item.
- `inventory/g7-install-verify.md` + `inventory/g7-release-readiness.md`
  committed; release readiness ends `not shipped — still missing
  push/release/npm` unless approval chain authorizes a bump (npm parity
  then mandatory same cycle).
- No fabricated savings; absent provider token data stays `UNKNOWN`.
- Reviewer verdict APPROVED / APPROVED-WITH-MINOR per task; no PASS
  without exercised verification.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/executor
tier separation is structurally unavailable; standing human-approved override
on record for C52–C68 (same host). Reviewer must still independently re-run
Verification Commands and refuse rubber-stamping.

## Planner Report

PLANNER_MODEL: devin/swe-2

## Planner Self-Audit

Checklist: scope = G7 only (final gate, no open non-goals); omp-scoped per
G0 verdict; replay read-only (never re-fires side effects, DR-FR05/07);
support bundle default-deny via existing `sanitizeForSupport`, never raw
prompt/evidence/secret; limits doc states cannot-reconstruct items
honestly (SPEC §7); release prep evidence-only, npm parity only if bump —
prepare-only default per C62 precedent; flag-off byte-identity preserved
(G7-FR07); waves ≤2 with disjoint file ownership; every task has happy +
≥2 distinct edges + named test files + verification commands; override
block present.

## Plan Review

REVIEWER: code-reviewer (plan-target) · MODEL: devin/swe-2 · DATE: 2026-09-25
VERDICT: APPROVED-WITH-MINOR

Blocking: none.

Verified: DR-10 coverage complete — all 7 G7-FR goals mapped to tasks
(FR01/02→001, FR03→002, FR04/07→003, FR05/06→004); anchors real
(eventStore.js:179/217, contract.js:64/78, runtimeConfig.js:777-790
10-key literal list confirmed, projector.js drop-and-count + salted-sha256
convention confirmed, sanitizeForSupport.js exists); queued G7 gate text
matches scope; waves ≤2 with disjoint file ownership and correct dep
ordering (003←001+002, 004←all); §7 cannot-reconstruct limits carried
verbatim requirement into TASK-003 AC; privacy contract is default-deny
through the existing gate; prepare-only default honors C62 + shipping
rules; Model-Tier Guard Override present in PLAN + all 4 tasks.

Minor (non-blocking):
1. TASK-003 test 6 is a doc-completeness check verified by `grep -c
   "cannot"` — weak proxy; executor MUST map each SPEC §7 bullet
   explicitly in the Executor Report, not rely on the count.
2. TASK-004 leaves `agentRuntimePackParity.test.js` conditional
   ("if viable… otherwise evidence doc") — acceptable, but the chosen
   branch must be recorded; a silent omission is a fail.
3. PLAN §3 says TASK-003 "imports nothing from W1" yet its doc depends
   on real signatures — sequencing note already present; keep W2 start
   after W1 merge as written.
