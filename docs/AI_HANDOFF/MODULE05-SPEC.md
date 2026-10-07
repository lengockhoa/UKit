# SPEC — C97 module5 idempotent image pending and decision appends
## 1. Problem and context
Canonical vision candidate grounding and concurrent decision probe are candidate-only. extract-image rewrites unread pending sha each cumulative scan; router treats as NEW. appendDecision stat-before-append races on fresh file. No confirmed count before executor RED/GREEN/review.
## 2. Goals
Idempotent pending notifications with preserved unread authority; one first TSV header and complete append-only decision rows under concurrent callers/processes.
## 3. Non-goals
No rotation/history rewrite, cross-lane image SHA redesign, analyzed fabrication, provider/tier changes, canonical image reads, skill/agent edits or native Codex hooks. Subagent pressure/grace observations are candidate-only out of scope pending canonical reproduction; reserve014/015, no automatic bug split/count.
## 4. User journeys
First image arms and hints; same unread image on later no-image prompt remains pending silently; distinct new image still hints. Concurrent decision writers each receive explicit success/failure and preserve all evidence.
## 5. Functional requirements
- FR-M5-001 (012): mark-pending exclusively creates marker; existing pending marker never overwritten/refreshed/reported NEW. Add alreadyPending; imageCount counts newly created markers, pendingMarkers contains only those; images remains empty. Router hints only NEW and excludes alreadyPending local refs from unresolvedLocal. Analyzed cases remain unchanged; ordinary detect/materialization behavior preserved.
- FR-M5-002 (012): Concurrent same-sha calls have exactly one NEW creator. Existing unread/corrupt pending remains on disk, no analyzed receipt created or gate bypassed. Corrupt marker produces a bounded diagnostic, not replacement: extractor JSON field `pendingDiagnostics` array of `{sha, code:"pending-marker-corrupt"}` and one stderr line `ukit-vision: pending marker corrupt sha=<sha> retained`; existing known sha/ref from current resolved input can be reported alreadyPending without trusting corrupt body. Genuine new pasted/path/URL and valid analyzed skip controls tested. No real user image/session access; tiny disposable fixtures only.
- FR-M5-003 (013): appendDecision emits exactly one header first on new/empty TSV; each successful concurrent same-process/multiprocess append creates one complete sanitized row. Nonempty existing log unchanged prefix, no rotation/repair. Invalid decision and write/lock failure return explicit appended:false; no dropped successful row or deadlock. Receipt wrapper/provider ownership untouched.
## 6. Fullstack scope
Local extractor, vision hook and ledger runtime only; UI/database/network migration N/A. Claude/omp advisory hook behavior covered; Codex shared extractor/ledger fixtures engine-neutral, no native pretool hook claim. Security unread gate and formula sanitization unchanged. Five matched before/after elapsed ms/stdout/stderr UTF8 bytes, median/max/environment/base; >10% and >20ms median growth explained to reviewer. Deployment byte-identical installed/template twins future release.
## 7. Data model
Existing pending `{sha, mediaType, ts, sessionId, source?, ref?}` unchanged. Add extractor JSON alreadyPending array of `{sha, path, mediaType, bytes:0, source?, ref?}` from current selected input; never claim materialized or analyzed. pendingMarkers/imageCount only newly armed, alreadyAnalyzed unchanged, images[]. Existing corrupt bytes remain unchanged; diagnostic identifies failure generically without image bytes. New C97-012-evidence.json/C97-013-evidence.json use canonical SPEC §7 fields; coordinator alone merges ledger.
TSV remains ts/phase/decision/why/evidence/result, one first header. Lock directory `.ukit/storage/decisions.tsv.lock` (new transient artifact) acquired exclusive mkdir; owner token file created exclusively, release only by token owner. Bound wait to2000ms with10ms async poll; owner file records `{pid, token, ts}`. Stale-owner recovery: reclaim only when the recorded pid is verifiably dead (`process.kill(pid,0)` ESRCH) AND ts is older than a 30000ms stale bound; reclaim removes only that exact lock directory then retries acquisition once per attempt. Live-pid foreign owner, EPERM, unreadable/partial owner file younger than the bound, or any doubt is never stolen: wait up to the timeout then return appended:false reason decision-log-lock-timeout. Exception before owner record completes removes only directory just acquired by caller. Hold lock across stat/header+row append, release finally. Git/runtime state authority not affected. Existing empty TSV gets header; existing nonempty including legacy duplicate headers untouched. No persistent schema migration.
## 8. API contract
Existing `appendDecision(projectRoot, {phase='', decision='', why='', evidence='', result='', now=Date.now()}={})` → Promise `{appended:true,path}` or `{appended:false,reason}` unchanged. preserve cell newline/tab trimming and formula prefix. Unknown I/O errors never reported success. Single append writes header+row under lock; do not create empty target then release before header. Mark-pending existing CLI --detect --mark-pending --json gains additive alreadyPending only; other fields same. Router reads optional alreadyPending defensively, backwards-compatible absent array. No new exports/options/config needed.
## 9. UI behavior
Repeated pending emits no NEW hint or false named-path-unresolved message; unread safety gate still asks analysis. Corruption diagnostics bounded; no false completion. TSV API error surfaced as explicit false, hook caller degradation unchanged.
## 10. Edge cases
No images; repeated sha; distinct new sha; pending corruption; concurrent markers; local refs resolved but already pending; analyzed receipts; marker permission failure; empty/existing log; Promise.all/multiple processes; invalid decision; formula/newline cells; foreign lock timeout; write failure.
## 11. Test matrix
| Area | Cases | File |
|---|---|---|
| Vision | first/repeat/new refs, concurrent exclusive creation, corruption/gate | tests/handoff/cycle97/visionPending.test.mjs (new) |
| Vision regression | existing extractor and hook contracts | tests/handoff/cycle4/extract-image.test.mjs; tests/handoff/cycle10/extract-image-contract.test.mjs; tests/handoff/cycle10/vision-router-hint.test.mjs |
| Decision | fresh/empty/history, concurrent rows/header, lock/error/sanitization | tests/hooks/c97DecisionAppendConcurrency.test.js (new) |
| Ledger regression | existing appendDecision API/receipts | tests/hooks/executionLedgerCli.test.js |
## 12. Acceptance criteria
FR001/002→012, FR003→013; actual per-root baseline RED, GREEN and independent review, five samples and twins; no marker gate bypass/history deletion/quota inflation. No product planner edits.
## 13. Migration / upgrade steps
Additive extractor field no migration; old pending bytes retained; no retroactive TSV header cleanup. Stale lock (dead pid AND older than bound) is reclaimed automatically per §8; live or ambiguous foreign locks are never stolen. Future install ships twins.
## 14. Open questions and chosen defaults
| Question | Default | Reason |
|---|---|---|
| Existing corrupt pending | preserve, diagnostic, alreadyPending identity from current input | cannot fabricate analyzed/rearm timestamp |
| Marker races | exclusive create | exists-write unsafe |
| TSV concurrency | interprocess bounded lock | header must precede all rows, including empty file |
| Old duplicate headers | preserve | append-only evidence contract |
| Subagent pressure/grace | queued candidate014/015 until canonical reproduction | stale source/payload semantics insufficient |
## 15. Review checklist
All FR/tasks, explicit additive schema and exact API, distinct edge tests, node:test/Vitest separation, twins/parents grounded, conservative gates, actual RED required, no fabricated native evidence.
