# SPEC — C78 crash-bug sweep: 24 confirmed crash/error bugs

## 1. Problem and context

A full-repo bug hunt (4 scout sweeps: core, render/index/manifest, CLI/scripts, decision/context/diagnostics/learning) confirmed 24 bugs that throw uncaught exceptions, escape typed-error contracts, or silently corrupt recovered state. Full evidence: `docs/AI_HANDOFF/inventory/c78-bug-inventory.md` (which cites the scout reports). Every bug below carries file:line, root cause, trigger, and the chosen fix. The fixes are all narrow guards — no API or behavior contract changes beyond "stop crashing".

## 2. Goals

- All 24 listed bugs fixed; each guarded by a regression test that fails on pre-fix code.
- `ukit index query/context/triage`, `ukit install`, agentRuntime recovery, and the three standalone scripts no longer crash on the documented triggers.
- Zero new runtime dependencies; no behavior change on the happy path.

## 3. Non-goals

- No refactor of the artifact schema version or migration system.
- No new features, no perf work, no docs-site changes.
- Modules audited clean by scouts are NOT re-swept (list in inventory).

## 4. User journeys

- Developer runs `ukit index query|context|triage` with a stale/hand-edited `.cache/index/*.json` containing a null item row → today: TypeError crash; after fix: null rows filtered, query succeeds.
- `ukit install` on a project whose detected packs filter out a required manifest dependency → today: abort with "requires missing item"; after fix: auto-include dep or skip dependent with warning (chosen: auto-include, §14).
- AgentRuntime recovers a plan after a crash mid-append to `continuations.jsonl` → today: all continuations dropped silently or SyntaxError escapes; after fix: per-line skip + typed errors.
- Operator runs `node scripts/perf/audit-perf.mjs --root` / `--extra-scan <dir>` → today: raw TypeError/EISDIR; after fix: usage error / `decision-coverage:` diagnostic exit 1.

## 5. Functional requirements

Convention: "guard" = try/catch + the stated fallback; "typed" = existing error class of that module. Every FR maps 1:1 to a bug ID in the inventory.

- FR-001 (CORE-01, `src/core/agentRuntime/eventStore.js:252` `readRecords`): parse each JSONL line in try/catch mirroring `parseJournalFile` (:96-127). Unparseable final line without trailing newline → discard (truncated tail); unparseable mid-file line → throw `EventStoreError('journal_corrupt')`. Given corrupt `continuations.jsonl` → When `recoverContinuations`/`consumeContinuation` → Then no raw SyntaxError.
- FR-002 (CORE-09, `eventStore.js:333` `migrateJournal`): wrap per-file `readFile` → `EventStoreError('journal_missing'|'journal_corrupt', name)`. Raced unlink between readdir and read → typed error, not raw fs error.
- FR-003 (CORE-02, `src/core/agentRuntime/vmEngine.js:421` `ensureInst`): try/catch plan-file `JSON.parse` → return `null` (deliver → 'unroutable'; resume → existing `VmEngineError('unknown_plan')`).
- FR-004 (CORE-03, `vmEngine.js:578-580` `state`): try/catch parse + plain-object guard on result; corrupt/non-object → `VmEngineError('unknown_plan')` (or `'corrupt_plan'`).
- FR-005 (CORE-04, `vmEngine.js:446-454`): per-line try/catch in the continuations replay loop inside `ensureInst` — skip unparseable lines, keep valid ones. One torn line must NOT drop all continuations.
- FR-006 (CORE-05, `src/core/output/index.js:460-461` `persistRawOutput`, call site :1323): try/catch around mkdir+writeFile → on failure return `{ rawSaved:false, rawPath:'', rawBytes:0 }` so `captureCompressedToolOutput` still returns its compression result.
- FR-007 (CORE-06, `src/core/agentRuntime/diagnostics.js:97` `loadJournal`): move/wrap the pre-read `fs.readFile` in try/catch → `DiagnosticsError` (journal_missing) or fall through to the guarded readJournal; raw fs error must not escape untyped.
- FR-008 (CORE-07, `src/core/experiments/dynamicWorkflow.js:394,487` `runProgram`): try/catch around `runner(...)` → failure result `{status:'runner-threw', failure:String(err?.message ?? err)}`; try/catch around `fallback(...)` → push `{taskId:null, reason:'fallback-threw'}` to blockers and return status `'blocked'`.
- FR-009 (CORE-08, `src/core/token/index.js:278-284` `readPromptCacheEntry` touch branch): try/catch around normalize+`writePromptCacheDocument` → on write failure `return touchedEntry`; a read API must not reject on cache-write failure.
- FR-010 (R1+R2, `src/index/queryIndex.js:57-59, 229, 266-283, 608-610`): add `safeItems(artifact)` = `(artifact?.items ?? []).filter(e => e && typeof e === 'object')`; use at every load site (`loadQuerySearchBundle`, `loadQuerySupportBundle`, `queryAnalog`, the :57 hot loop) instead of `x.items ?? []`. Also fold into `ensureArtifact` (`items: items.filter(Boolean)`) so all callers benefit.
- FR-011 (R8, `src/index/relatedTests.js:171-176`): filter analog rows before deref: `(analogsMap.get(f) ?? []).filter(a => a && typeof a.filePath === 'string').slice(0,3)`.
- FR-012 (CLI-5, `src/index/relatedTests.js:127-128` + `src/bug/triageBug.js:34`): normalize `readArtifact` result — coerce non-array `items` to `[]` (ensureArtifact-equivalent, mirroring queryIndex.js:672-680). Then `ukit index triage` survives `{"items":"corrupted"}` analogs.json/relations.json.
- FR-013 (R3, `src/index/buildIndex.js:2411-2417` `classifyArchetypes`): guard `s.name` — `typeof s.name === 'string' &&` before `.toLowerCase()` (also tolerate null symbol rows: `s?.name` guard for the `s.type === 'component-name'` read).
- FR-014 (R4, `src/manifest/selectItems.js:39-41` `resolveItemOrder`): dependency filtered out of the selected set → auto-include it (walk `requires` transitively), NOT throw. Chosen over skip-dependent because install completeness beats minimalism (§14).
- FR-015 (R5, `src/render/instructionRenderer.js:189-197`): wrap each `readFileSync`/`YAML.parse`/`JSON.parse` of layout.yaml, repo-vars.yaml, package.json, and the 5 SOURCE_FILES overlays in try/catch → rethrow as `Failed to read render input <rel>: <code|message>`.
- FR-016 (R6, `instructionRenderer.js:205-207`): `fs.mkdirSync(path.dirname(abs(target)), {recursive:true})` before each `writeFileSync` (or route through existing writeFileAtomic/ensureDir helper if one exists in-repo).
- FR-017 (DEC-1, `src/decision/client.js:266-268` + :194-200): wrap `encodeBatch`/`JSON.stringify` in try/catch → `outcome('invalid', {fallbackCode:'malformed-question', checkpoint})`, and generalize the assertStateBudget rethrow — mirror shipped twin `template_project/.claude/ukit/index/unic-decision.mjs:575-586`. requestBatch keeps its never-throws contract.
- FR-018 (DEC-2, `src/decision/protocol.js:171-174` `validateValue` choice branch): `if (!Array.isArray(question.candidates) || !question.candidates.includes(value)) return 'out-of-enum';`
- FR-019 (CLI-1+CLI-2, `scripts/perf/audit-perf.mjs:92-95, 396-397, 1177`): (a) parseArgs — when a value flag's `next` is `undefined` or starts with `--`, throw/print usage + `process.exit(1)` (mirror decision-coverage.mjs:172-177); (b) `loadSettings` — try/catch readFileSync+JSON.parse → degrade to `{file:candidate, settings:null}`; (c) add top-level `.catch` on `main()` so any residual rejection prints `[audit-perf] <msg>` + exit 1.
- FR-020 (CLI-3, `scripts/bench/parallel-agents.mjs:148-155`): after filtering, `if (eligible.length === 0) fail('no level met slowdown limit (base wall clock 0ms?)')`; seed reduce with `rows[0]`; treat `wallClockMs === 0` as unmeasurable.
- FR-021 (CLI-4, `scripts/bench/recorder-overhead.mjs:87-88`): wrap the module-top-level corpus `JSON.parse(readFileSync)` + `flatMap` in try/catch → `console.error('recorder-overhead: cannot load <path> — run 'node scripts/bench/data-foundation.mjs --fixture' first')` + `process.exit(1)` (pattern: data-foundation.mjs:543-546).
- FR-022 (CLI-6, `scripts/audit/decision-coverage.mjs:263,295`): (a) `main().catch`/try inside main so scan errors print `decision-coverage: cannot read <file>: <code>` + exit 1; (b) `--extra-scan` values validated `fs.statSync(...).isFile()` (or caught EISDIR) before `readFileSync`.

## 6. Fullstack scope

### Backend
17 source files listed in §5 + PLAN §2 table. No framework/web layer.
### Database / schema / migrations
N/A — file-based artifacts only; no schema version bumps (guards are reader-side, backward compatible with existing artifacts).
### API contract
`requestBatch` keeps its documented never-throws contract (now enforced); `resolveItemOrder` stops throwing on filtered-out deps (auto-includes); `readRecords`/`migrateJournal`/`loadJournal` keep typed-error contracts; all other fixes are internal.
### Frontend UI and state
N/A — CLI/library code.
### Integration
Tasks are file-disjoint; TASK-007 (queryIndex + relatedTests + triageBug caller contract) is the one cross-file group, kept in a single task deliberately.
### Security and permissions
No new input-trust surface — fixes harden handling of on-disk data that is already untrusted.
### Performance
Filters run once per artifact load (O(items)); no hot-path cost beyond a `filter(Boolean)`/`Array.isArray` per row already being iterated.
### Observability / logging
Skipped-lines and degraded paths use each module's existing style (typed error codes / advisory warnings); no new log framework.
### Deployment and rollback
No flags. Rollback = revert per-wave commits.

## 7. Data model

No schema changes. Invariants gained: index-artifact `items` arrays may contain non-object rows and readers must tolerate them; JSONL sidecars may have torn final lines.

## 8. API contract

N/A — no network endpoints; covered in §6 API contract.

## 9. UI behavior

N/A — CLI. Error copy specified per-FR (`decision-coverage: cannot read <file>: <code>`, `recorder-overhead: cannot load <path>`, usage-error for missing flag values).

## 10. Edge cases

- Corrupt artifact row types: `null`, string, number, `{name:null}` symbol rows.
- Torn JSONL tail (crash mid-append) vs mid-file corruption (must still throw typed).
- TOCTOU: file deleted between existsSync/readdir and read.
- `wallClockMs === 0` (sub-ms command), `eligible` empty.
- `candidates` missing/non-array on choice questions via direct `parseBatchResponse`.
- `--extra-scan` pointing at a directory (EISDIR) and flag-as-last-arg (missing value).
- EACCES/ENOSPC on `.ukit/storage/tee/` and prompt-cache writes.

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| eventStore JSONL + migrate | torn tail skipped; mid-corrupt typed; raced unlink typed | tests/core/agentRuntime/eventStore.test.js |
| vmEngine plan load + continuations | corrupt plan → null/typed; torn line keeps valid continuations | tests/core/agentRuntime/vmEngine.test.js |
| output persistRawOutput | EACCES tee dir → rawSaved:false, result still returned | tests/core/outputCompression.test.js |
| diagnostics loadJournal | TOCTOU delete → DiagnosticsError | tests/core/agentRuntime/diagnostics.test.js |
| dynamicWorkflow | throwing runner → failure result; throwing fallback → blocked | tests/core/experimentsDynamicWorkflow.test.js |
| token readPromptCacheEntry | touch on unwritable cache → returns touchedEntry | tests/core/tokenPipeline.test.js |
| queryIndex null rows | null rows in files/hotspots/tests-map/analogs → query OK | tests/index/queryIndexRobustness.test.js (new) |
| relatedTests + triageBug | null analog rows; non-array items → triage OK | tests/index/relatedTestsRobustness.test.js (new) |
| buildIndex classifyArchetypes | `{name:null}` reused symbol row → no throw | tests/index/buildIndexArchetypes.test.js (new) |
| selectItems resolveItemOrder | filtered-out required dep → auto-included, no throw | tests/manifest/selectItems.test.js |
| instructionRenderer | missing overlay → typed error; missing target dir → mkdir'd | tests/consistency/instructionRender.test.js |
| decision client+protocol | malformed question → invalid outcome; candidates non-array → out-of-enum | tests/decision/client.test.js, tests/decision/protocol.test.js |
| audit-perf | flag w/o value → usage exit 1; corrupt settings → degrade | tests/scripts/auditPerf.test.js (new) |
| parallel-agents | `--cmd true` wallClock 0 → clear fail msg, no TypeError | tests/scripts/parallelAgentsTimeout.test.js |
| recorder-overhead | corrupt fixture → diagnostic exit 1 | tests/scripts/recorderOverhead.test.js (new) |
| decision-coverage | `--extra-scan <dir>` → `cannot read …` exit 1 | tests/scripts/decisionCoverage.test.js |

## 12. Acceptance criteria

- [ ] All 24 FRs implemented; every task's Verification Commands pass.
- [ ] Each bug has a regression test that is RED on pre-fix code (executor records RED_OUTPUT).
- [ ] Full `yarn test` green at end of cycle (wave-boundary regression net).
- [ ] `git status` clean at end (per RUN.md ExitPredicate).

## 13. Migration / upgrade steps

N/A — reader-side guards only; existing on-disk artifacts (including corrupt ones) need no migration.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| FR-014: filtered-out required dep — auto-include or skip dependent? | Auto-include dep transitively | `requires` is a hard dependency; skipping the dependent silently breaks install intent. Auto-include is the least surprising fix and keeps `ukit install` total. |
| FR-001: mid-file corrupt JSONL line — skip or throw? | Throw `EventStoreError('journal_corrupt')` | Matches parseJournalFile's documented contract (truncated tail recoverable; mid-file corruption is real corruption, fail-closed). |
| FR-012: normalize in relatedTests.readArtifact or catch in triageBug? | Normalize in relatedTests (ensureArtifact-equivalent) | Inventory recommends the ensureArtifact route; fixes all callers, not just triage. Keep the cache re-throw (transient fs errors should still surface). |
| FR-004: corrupt plan in `state()` — `unknown_plan` or `corrupt_plan`? | `VmEngineError('unknown_plan')` | Consistent with the missing-file branch; avoids introducing a new code consumers must learn. |
| FR-019c/FR-022a: catch style for script mains | `.catch`/typed exit at top of main, matching each script's existing `fail()`/diagnostic idiom | Scripts already own their diagnostic voice; bin/ukit-style wrapper is for the CLI lane only. |
| Regression tests for pre-fix RED where guard makes old crash unreachable in new code? | Executor writes test asserting post-fix behavior; RED shown by running the same test against unfixed source (git stash / targeted repro) | Standard TDD loop per RULES Phase 3 — RED_OUTPUT pasted in report. |

## 15. Review checklist

- [x] Every FR testable (concrete trigger + expected outcome given).
- [x] All layers covered or N/A with reason.
- [x] No vague instructions — every fix names the guard and fallback.
- [x] Dependencies between parts recorded (all none — file-disjoint).
- [x] Phase 0 sweep: INDEX shows C77 archived/done, inventory is the only pending input; no stale tasks; uncommitted WIP = only RUN.md cursor + the inventory file itself (folded into this cycle).
