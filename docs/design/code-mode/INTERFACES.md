# Code Mode — module interfaces (internal contract)

Installed runtime dir: `template_project/.claude/ukit/codemode/` (written `C/` below). Plain ESM `.mjs`, Node >= 20, no npm deps.
All modules take `projectRoot` explicitly; state lives under `<projectRoot>/.ukit/storage/codemode/`.
Nothing here persists generated program source: only `programSha256` (first 16 hex) and sizes.

## C/contracts.mjs (owner: runtime workstream)
- `CONTRACT = { request:'ukit.codemode.request/1', result:'ukit.codemode.result/1', error:'ukit.codemode.error/1', budget:'ukit.codemode.budget/1', toolCall:'ukit.codemode.tool-call/1', cleanup:'ukit.codemode.cleanup/1', recovery:'ukit.codemode.recovery/1', capability:'ukit.codemode.capability/1', policy:'ukit.codemode.policy/1', verification:'ukit.codemode.verification/1' }`
- `checkContract(obj, kind)` -> `{ok:true}|{ok:false, reason:'missing'|'incompatible-major'|'malformed'}` (major must match; minor may be higher).
- `DEFAULT_BUDGETS` = { heapBytes: 64 MiB, stackBytes: 1 MiB, deadlineMs: 60000, maxToolCalls: 200, maxBatch: 16, maxResultBytes: 32768, maxProgramBytes: 65536, maxToolResultBytes: 1 MiB, maxConcurrent: 4 }
- `newExecutionId()` -> 'cx-' + time-sortable + random; `newOperationId(executionId, seq, i)`.
- `makeRequest({program, projectRoot, sessionId, agentId, parentTaskId, integration, modelKey, deadlineAt, cancelRef, budgets})` -> validated frozen object (throws CodeModeError 'bad-request').
- `FAILURE_CATEGORIES`: syntax, unsupported-feature, invalid-args, unknown-tool, model-output, runtime-init, runtime-crash, timeout, memory, cpu, output-too-large, tool-call-limit, mcp-unavailable, gateway, permission-denied, cancelled, owner-stop, product-failure, test-failure, uncertain-effect, program-too-large, bad-request, internal, unavailable.
- `RECOVERY_POLICY[category]` -> `{ origin:'model'|'runtime'|'resource'|'authorization'|'owner'|'product'|'effect', action:'repair-once'|'fallback'|'reduce-then-fallback'|'reconcile-then-fallback'|'respect-denial'|'stop'|'investigate', technical: bool (counts toward breaker), repairable: bool }`. Every category has an entry (req 440).
- `OP_STATES` = NOT_STARTED, AUTHORIZED, DISPATCHED, SUCCEEDED, FAILED_BEFORE_EFFECT, FAILED_AFTER_EFFECT, UNKNOWN, CANCELLED, DENIED, VERIFIED.
- `OP_CLASSES` = pure, read-only, idempotent-write, non-idempotent-write, external, irreversible (reuse names compatible with src/core/agentRuntime/contract.js SIDE_EFFECT_CLASSES where possible).

## C/policy.mjs, C/breaker.mjs, C/registry.mjs (owner: policy workstream)
- `readCodeModeConfig(projectRoot)` -> merged `{enabled, mode:'auto'|'traditional'|'prefer', writes:false, budgets, breaker:{threshold:2, cooldownMs, halfOpenProbes:1}, diagnostics:{retentionHours:24, maxBytes:50 MiB}}` from `.ukit/storage/config.json` key `codeMode` + defaults. Missing/corrupt -> defaults with `enabled` as configured default; explicit `enabled:false` always wins (persisted across restarts).
- `decide({projectRoot, sessionId, integration, modelKey, tools, now})` -> `{allow:boolean, strategy:'programmatic'|'traditional', reasons:[code...], scope?:'session'|'model'|'provider'|'tool'|'global', retryAfterMs?}`. Owner STOP active -> allow:false reason 'owner-stop'.
- `recordOutcome({projectRoot, sessionId, integration, modelKey, tools, category|null, durationMs, toolCalls, resultBytes, intermediateBytes, now})` -> updates breaker (consecutive technical failures, success rate window, budget violations, recovery rate) and capability registry; returns `{suspended?:{scope, until}}`.
- `suspend/resume({projectRoot, scope, key, untilMs|null, by:'user'|'auto'})`; user disable survives restarts; auto suspension expires and half-opens.
- Registry key: `{integration, provider|null, reportedModel|null, alias|null}`; records `identity:'observed'|'alias-only'|'unknown'`, counters (syntaxOk/total, execOk/total, argsOk/total, fallbacks, latency p50 est), `firstSeen,lastSeen,expiresAt`; bounded (max entries, LRU) and expires (TTL, material config change hash).
- `observeModel({projectRoot, sessionId, integration, reportedModel, alias, provider, source})` -> `{changed:boolean, previous, current, uncertain:boolean}` (hidden identity never invented).

## C/journal.mjs (owner: policy workstream)
- `openJournal({projectRoot, sessionId, executionId})` -> `{ record(opId, {state, class, tool, targetDigest?, evidence?, dependsOn?}), get(opId), unresolved(), close() }`. Append-only JSONL per session, atomic line writes (single write call, O_APPEND), torn-tail tolerant reader, bounded (segment cap, compaction keeps unresolved ops), no payloads (targets are relative paths or digests; content -> sha256).
- `reconcileSession({projectRoot, sessionId, probe})` -> resolves UNKNOWN/DISPATCHED using `probe(op)` -> SUCCEEDED|FAILED_BEFORE_EFFECT|UNKNOWN; never replays.

## C/scheduler.mjs (owner: policy workstream)
- `acquireSlot({projectRoot, executionId, deadlineAt, signal, maxConcurrent})` -> `{release(), slot}`; cross-process slots in os.tmpdir()/ukit-codemode-slots-<uid>/ (lock files with pid + process start identity; stale reclaimed only when owner pid is dead or identity mismatches). Adaptive limit = min(maxConcurrent, max(1, floor(cpus/2)), memory-based by os.freemem()). Waits with fs.watch/timeout backoff, no busy loop. Rejects with 'timeout' if deadline passes, 'cancelled' on signal.
- `registerChild({projectRoot, executionId, pid})` / `unregisterChild` ; `sweepOrphans({projectRoot})` kills only children recorded by this runtime whose parent server is dead AND whose identity (pid + start time / command contains ukit-native) still matches; returns counts.

## C/telemetry.mjs (owner: policy workstream)
- `emitCodeMode(projectRoot, record)` -> bounded JSONL under `.ukit/storage/codemode/telemetry/`, rotation, retention 24 h, ceiling 50 MiB total for codemode diagnostics, redaction via runtime `sensitive-value-scanner.mjs` redactText, allowlisted fields only (strategy, reasonCodes, durations, toolCalls, resultBytes, intermediateBytes, fallbackCategory, cleanupOutcome, recoveryOutcome, peakMemory, ownedProcesses, programSha256). Never program source.

## C/engine.mjs, C/broker.mjs, C/tools.mjs, C/run.mjs (owner: runtime workstream)
- Engine adapter interface: `{ id, available() -> {ok, reason}, execute({program, tools, budgets, signal, onToolCall(batch) -> Promise<results>}) -> result }`. Implementations: `nativeQuickJsEngine` (ukit-native op `codemode` through index/lib/native.mjs openNativeSession; hard kill at deadline+grace), `unavailableEngine`.
- Broker: `createBroker({projectRoot, session, authorization, journal, signal, config})` -> `{ tools: names[], dispatch(batch) -> results }`; each call: validate args by tool schema -> STOP check -> authorization (project confinement by realpath, protect-files evaluateFileGuard, sensitive-data-guard runHook with a synthetic Read/Grep/Glob payload, Claude settings deny rules) -> journal AUTHORIZED/DISPATCHED -> run -> SUCCEEDED/FAILED -> bounded result. Reads run in parallel (bounded); writes serialized and target-overlap checked.
- `executeProgram(req, deps)` -> result contract (`status: ok|fallback|denied|stopped|error`, `value`, `category`, `guidance`, `completedOps`, `stats`) — never throws to the MCP layer.
