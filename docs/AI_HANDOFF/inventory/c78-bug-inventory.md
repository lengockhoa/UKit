# Bug inventory — 24 confirmed crash/error bugs (evidence in scout reports)

Grouping rule: tasks grouped by file set; no two same-wave tasks share a file.

## Task → files → bugs
- TASK-001 eventStore.js: CORE-01 (readRecords unguarded JSON.parse :252), CORE-09 (migrateJournal per-file readFile outside try :333)
- TASK-002 vmEngine.js: CORE-02 (ensureInst plan JSON.parse :421), CORE-03 (state() plan parse+shape :578), CORE-04 (torn continuation line drops all :446)
- TASK-003 output/index.js: CORE-05 (persistRawOutput unguarded writeFile :461, caller :1323)
- TASK-004 agentRuntime/diagnostics.js: CORE-06 (loadJournal TOCTOU read :97)
- TASK-005 experiments/dynamicWorkflow.js: CORE-07 (runner :394 + fallback :487 throw escapes)
- TASK-006 token/index.js: CORE-08 (readPromptCacheEntry touch:true unguarded write :278-284)
- TASK-007 queryIndex.js + relatedTests.js (coordinated): R1 (:57 null filePath), R2 (support-bundle null entries + queryAnalog :608), R8 (relatedTests :171 analog.filePath), CLI-5 (relatedTests artifact.items raw shape → buildRelatedTestLookups + cache re-throw; triageBug call site)
- TASK-008 buildIndex.js: R3 (classifyArchetypes s.name.toLowerCase :2411)
- TASK-009 manifest/selectItems.js: R4 (resolveItemOrder throws on filtered-out required dep :39)
- TASK-010 render/instructionRenderer.js: R5 (unguarded reads :189-197), R6 (writeFileSync no mkdir :205)
- TASK-011 decision/client.js + protocol.js: DEC-1 (requestBatch rethrows encodeBatch :266 vs shipped twin guards), DEC-2 (validateValue choice branch derefs question.candidates without Array check)
- TASK-012 scripts/perf/audit-perf.mjs: CLI-1 (parseArgs missing-value TypeError), CLI-2 (loadSettings unguarded JSON.parse; bare await main() :1177)
- TASK-013 scripts/bench/parallel-agents.mjs: CLI-3 (wallClockMs=0 → NaN → empty eligible → reduce TypeError)
- TASK-014 scripts/bench/recorder-overhead.mjs: CLI-4 (module-top-level JSON.parse of fixture, no guard)
- TASK-015 scripts/audit/decision-coverage.mjs: CLI-6 (bare main() :295 + unguarded readFileSync scan loop)

## Waves (all Dependencies: none → Wave 1 = 15 tasks > maxParallelAgents 2 → consecutive batches of 2)
Max 2 concurrent. Batches: (001,002),(003,004),(005,006),(007,008),(009,010),(011,012),(013,014),(015)

## Evidence detail (verbatim in scout outputs)
- HuntCore report: agent://HuntCore (full per-bug evidence+fixes, already captured)
- HuntCli: scripts lack top-level catch; bin/ukit wraps runCli but standalone node scripts don't. decision-coverage scan loop EISDIR/EACCES escapes.
- HuntRender: ensureArtifact only repairs non-array items, never null entries inside; cached-then-deleted rejected promise bricks query lane. resolveItemOrder filter-before-order provably throws on platform.full.yaml chains (duraone-ref-* → duraone-skill etc). Render reads layout.yaml/repo-vars.yaml/package.json/5 overlays bare sync.
- HuntCtxLearn: DEC-1 is a drift bug — shipped twin template_project/.claude/ukit/index/unic-decision.mjs:575-586 wraps encodeBatch in try/catch → outcome('invalid','malformed-question'); src version lacks it. DEC-2: validateValue 'choice' branch derefs candidates.length unchecked inside exported parseBatchResponse.
