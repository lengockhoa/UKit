# C97 module5 — pending image idempotency and decision-log initialization

## §1 Intent
Stop repeated new-image hints for unchanged unread images without closing their safety gate, and prevent concurrent first decision appends from duplicating TSV headers or losing rows. Two grounded candidates only; actual executor RED and independent review precede counting.
## §2 Scope
TASK012 owns extractor/router twins, new disposable vision test and evidence. TASK013 owns execution-ledger twins, new concurrency test and evidence. Disjoint wave1 of two, max2. No shared RUN/INDEX/ledger/current task reports edits. Pressure grounding completed but remains candidate-only/outside this cycle slice: canonical output-compression.mjs1379–1386 and1451–1460 confirms parent session_id pressure path without agent_id guard; host payload ownership and actual wrong parent write still need disposable reproduction before TASK014. Secondary hardcap grace TASK015 remains reserved, not separately counted until distinct ownership defect proven. No new pressure task inferred from stale baseline or mere missing guard. No speculative retention/rotation bug, analyzed-receipt fabrication, cross-lane SHA identity redesign, skill/agent edits or native Codex hook claim. Modules3/4 reviews separate; module6 consolidated shipping remains queued.
## §3 Approach
012: current extractor filters analyzed only, rewrites existing pending marker and returns it as newly armed; router reads pendingMarkers as NEW. Exclusively create pending marker (wx), report EEXIST via additive alreadyPending array, never refresh unread marker bytes/timestamp. Router excludes existing pending local refs from unresolved diagnostics, hints only newly armed markers. Corrupt existing pending stays unresolved evidence, never analyzed; retain bytes and report diagnostic, without resetting timestamp or false new-input hint. Preserve existing unread gate, analyzed handling, empty images[]/bytes0 contract, pasted/path/URL reference identity and ordinary extraction. Race-safe creation prevents duplicate NEW responses for same sha; do not use exists→write. Pending gate unchanged.
013: appendDecision currently stat→append includes header independently in racing callers; canonical probe20 appends yields17 headers20 rows. Serialize header initialization and appends with bounded per-target interprocess locking/exclusive ownership, including first/empty files; one header first, every successful row once. Preserve existing nonempty history byte-for-byte prefix; never rotate/delete/rewrite log or retroactively remove old duplicate headers. Unknown/timeout lock state returns appended:false with explicit bounded reason, not unsafe stale-lock deletion or infinite wait. Release only owned lock; concurrent processes matter, not just Promise.all. Existing sanitization/schema/API preserved. Lock protocol details fixed in SPEC; no decision-plane provider inference.
Five matched baseline/fixed samples elapsed ms/stdout/stderr bytes, medians/max/base/environment. >10% and >20ms median growth needs reviewer explanation, never safety weakened. Existing tests targeted; no duplicate broad suites.
## §4 Test Plan
| Type | Test Name | Expected |
|---|---|---|
| happy | First pasted/path/URL image | one new pending marker, imageCount1, images[], hint once |
| regression | Repeated cumulative transcript/no-image notification | pending bytes/ts unchanged, pendingMarkers[], alreadyPending1, no NEW hint |
| boundary/security | Real distinct new image with unread older image | exactly one NEW marker/hint, older pending preserved and gate remains open |
| concurrency/corruption | Concurrent creation and corrupt pending | one creator per sha; existing invalid bytes untouched, diagnostic, never analyzed |
| regression/concurrency | Fresh concurrent decision writers, same/multiple processes | exactly one header first and N distinct complete rows |
| boundary | Empty existing file, sequential/history append | header once for empty; nonempty history exact prefix preserved |
| malformed/error | Invalid decision/formula cells/locked or unwritable target | invalid appended:false; cells sanitized; lock timeout/write failure explicit false without history loss |
## §5 Verification
No lint/typecheck scripts in package.json. Existing handoff tests are Node scripts excluded by Vitest; cycle10 contract uses plain assert, acceptable under node --test. Installed twins consumed by vision tests.
```bash
node --test tests/handoff/cycle97/visionPending.test.mjs tests/handoff/cycle4/extract-image.test.mjs tests/handoff/cycle10/extract-image-contract.test.mjs tests/handoff/cycle10/vision-router-hint.test.mjs
yarn test tests/hooks/c97DecisionAppendConcurrency.test.js tests/hooks/executionLedgerCli.test.js tests/index/indexCoreParity.test.js
cmp template_project/.claude/ukit/index/extract-image.mjs .claude/ukit/index/extract-image.mjs
cmp template_project/.claude/hooks/vision-router.sh .claude/hooks/vision-router.sh
cmp template_project/.claude/ukit/runtime/execution-ledger.mjs .claude/ukit/runtime/execution-ledger.mjs
```
Coordinator full yarn test once after reviewed wave; not per executor.
## §6 Acceptance
- [ ] FR-M5-001→012: actual repeated-pending baseline RED; fixed idempotent marker/NEW reporting and local-ref suppression, new-image hints preserved, unread gate unchanged.
- [ ] FR-M5-002→012: exclusive concurrent creation, corrupted/existing pending preserved, no synthetic analyzed receipt; Claude/omp hook fixture and engine-neutral extractor evidence, Codex advisory limits explicit.
- [ ] FR-M5-003→013: actual header-race RED; one header and all successful unique rows across concurrent processes, append-only history/sanitization/error semantics intact.
- [ ] Both: five matched samples, twins/parity targeted fresh verification and different-model review; candidates not counted by symptom or quota.
## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: router alreadyPending refs must suppress false unresolved warning; interprocess lock and empty-file behavior specified rather than exclusive-create header-only race; no destructive telemetry retention.
Known gaps: actual executor RED/GREEN pending; pressure-agent extra findings excluded; module6 shipping not part of this module.
## Planner Report
PLANNER_MODEL: unic-opus

## Plan Review Log
### Round 1 — 2026-10-07 · unic-opus
Status: Issues Found

COMPLETENESS:
  - SPEC §7 says corrupt pending yields a "bounded diagnostic" but no output channel/field is defined (API §8 allows only additive alreadyPending). TASK-012 case 5 cannot assert it. Fix: name the field (e.g. alreadyPending[].corrupt:true) or stderr line and test it.
CONSISTENCY:
  - SPEC §7 / TASK-013 (lock): an owner killed while holding `.ukit/storage/decisions.tsv.lock` makes every later appendDecision return appended:false forever (no stale recovery; "explicit owner recovery" has no actor). Today's append never fails this way, so this is a telemetry-availability regression. Fix: owner file records pid+ts; reclaim only when pid is dead AND age exceeds a bound, via atomic rename of the observed token; keep timeout->appended:false for live foreign owners; add a test with a dead-pid stale lock.
CLARITY:
  - Fresh-RED requirements, wx exclusive create (extract-image.mjs:681/698 currently writeFileSync), router pendingMarkers consumption (vision-router.sh:326-343), disposable fixtures, no analyzed fabrication, three-engine honesty (Codex engine-neutral only): clear.
SCOPE:
  - 012 (extractor/router/vision test/evidence) and 013 (ledger/test/evidence) are file-disjoint; 014/015 correctly excluded and uncounted. Target-count budget dismissals acceptable.
YAGNI:
  - none

NOTES: Append-only history and unread gate preserved. Fix the stale-lock recovery and corrupt-diagnostic channel, then Approved.
### Round 2 — 2026-10-07 · unic-opus (modules 5 and 6)
Status: Approved
- M5 stale lock: MODULE05-SPEC.md:18 records {pid,token,ts}; reclaim only if pid dead (ESRCH) AND ts older than 30000ms, removes only that exact dir; EPERM/live/partial/doubt never stolen, timeout returns appended:false decision-log-lock-timeout. TASK-013 case 6 covers dead+stale reclaim and fresh-dead/live not reclaimed. Sufficient.
- M5 corrupt diagnostic: SPEC:12 and TASK-012 case 5 name pendingDiagnostics[{sha,code:"pending-marker-corrupt"}] plus exact stderr line; bytes retained. Sufficient.
- M6: SPEC:13/25 and TASK-017 case 3 compare tag peeled commit and GH targetCommitish to RELEASE_COMMIT recorded before tagging; HEAD informational. 017 targets list render outputs (line 16). Sufficient.
- Minor (non-blocking): when the tag already exists, GitHub may report targetCommitish as a branch name (main), not a SHA; executor should treat tagName + peeled tag commit as authoritative and targetCommitish as branch-or-SHA.
