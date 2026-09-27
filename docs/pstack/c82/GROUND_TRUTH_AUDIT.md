# C82 GROUND_TRUTH_AUDIT — UKit production call-path trace + module status

Cycle: C83 wave 1 / TASK-001 · Base: `main` @ f158c829 · Package: `ukit 3.3.3` (`node bin/ukit --version` → `ukit 3.3.3`, run 2026-09-27 in `.worktrees/task-001`).

Status enum (exactly these values): `running-real` | `coded-not-wired` | `config-only` | `docs-only` | `unverified`.

- `running-real` — a production trigger reaches the code (host hook registration, extension bridge event, CLI dispatch, or the trigger script itself). Instruction-mediated invocations (the agent is *told* to run a helper) count as `running-real` with the caveat named in Evidence, because the instruction IS the shipped wiring on engines without a hook bus.
- `coded-not-wired` — implementation exists; no production caller on that engine reaches it.
- `config-only` — only a config key / flag exists; no code path consumes it on that surface.
- `docs-only` — the mechanism exists only as instructions/markdown; no executable artifact.
- `unverified` — could not be resolved after tracing; reason stated, never guessed.

Method note: two parallel implementation families exist — canonical `src/**` modules (the npm package,
reachable via `bin/ukit` → `src/cli/index.js`) and shipped self-contained mirrors under
`template_project/.claude/ukit/**` + `template_project/.claude/hooks/**` (installed into target
projects; they cannot import `src/`). Parity between twin and canonical is lock-tested
(e.g. `tests/consistency/executionContractSync.test.js`, `tests/index/unicDecision.test.js`).
A `src/` module being "live" on the maintainer CLI is stated separately from the agent-session
mirror being live — they are different callers.

## Call-Path Trace

Anchor format: `path:symbol` (or file:line). All paths repo-relative.

### 1. Engine adapters — what `ukit install` writes per engine

| Engine | Wired artifact | Anchor |
|---|---|---|
| Claude Code | `.claude/settings.json` hook registrations + `.claude/hooks/*` + `.claude/ukit/{index,runtime}/*` + `CLAUDE.md` + skills/agents/commands | `template_project/.claude/settings.json:60-180` (hooks block) |
| Codex | `AGENTS.md` (root, shared) + `.codex/README.md` + `.codex/settings.json` + symlinks `.codex/{skills,ukit,agents}` → `.claude/*` | `manifests/platform.full.yaml:2031-2094` (link items), `src/cli/adapters.js:3-21` (codex adapter) |
| omp | `.omp/AGENTS.md` (`@../AGENTS.md` import) + `.omp/RULES.md` + `.omp/config.yml` + extension bridge `.omp/hooks/pre/ukit-bridge.js` + real files `.omp/agents/*.md` | `src/cli/adapters.js:23-57`, `manifests/platform.full.yaml:1905-2028`, `template_project/.omp/AGENTS.md:9` |

Install pipeline anchor: `src/cli/index.js:19 runCli` (default command `install`) → `src/cli/commands/install.js` → `src/core/runInstallPipeline.js:483` (`writeCliLocator` writes `.ukit/storage/cli.json` — the trusted node+bin locator that hooks later use to spawn the CLI). Engine selection: `src/cli/adapters.js:74 parseToolsArg` / `:101 resolveOptionalToolKeys`; default = all three (`DEFAULT_OPTIONAL_TOOL_KEYS`, adapters.js:61).

### 2. Router / skill-agent selection

**Hook-path router (Claude Code + omp):**
`UserPromptSubmit` + `PreToolUse Edit|Write` chains → `skill-router.sh` (3268 lines, routing logic inlined) → reads `route-catalog.mjs` (loadRouteCatalog, skill-router.sh:300) and `index-core.mjs` (:313) → writes `.claude/ukit/skill-router-state.json` (STATE_FILE, skill-router.sh:137) → writes route audit entries `.ukit/storage/cache/route-audit.json` (skill-router.sh:2810). The hook writes `completionEvidence`, `executionMode`, `approachSelector`, `continuationState`, `nextActionType` etc. into router state (skill-router.sh:659-703).

**Helper router (instruction-mediated, all engines incl. Codex):**
`route-task.mjs` (6086 lines) invoked by agent per instruction docs — `template_project/AGENTS.md:61`, `template_project/CLAUDE.md:61`, `template_project/.codex/README.md:59`. It additionally emits: ResolvedTaskRoute schema (stage `routing.routeSchema`), rigor, fastPath, riskFloor (route-task.mjs:80-123), decision-plane shadow batch (:1868-2112, spawns `unic-decision.mjs` via spawnSync :2062-2071), resumable-run record + ledger pointer (`emitResumableRun` :2212-2273 → `recordLedgerEvent` :2257), decision receipts → `decisions.tsv` (`appendDecisionReceipt` :2095-2107), and the Codex self-improve trigger (:1727-1733).

**KEY FINDING — two distinct router implementations, not one shared mirror:**
`grep -c "route-task" template_project/.claude/hooks/skill-router.sh` → **0**. The hook router reimplements routing inline and does NOT spawn `route-task.mjs`. Feature parity gap measured in source: `skill-router.sh` contains `completionEvidence` (9 hits) but `rigor` (0 hits), `resumable` (0), `fastPath` (0), `decisionPlane` (0), `decisions.tsv` (0). Therefore on Claude Code and omp the rigor-schema / fast-path / decision-shadow / resumable-run emissions exist only when the model chooses to invoke `route-task.mjs` itself (instruction-mediated), not on the automatic hook path. This contradicts `manifests/engineConformance.yaml:12` `routeParity: shared-mirror "all engines route through the same route-task.mjs"` — see Per-Engine Findings.

### 3. Hooks — event surface per engine

Claude Code hook matrix (all via `hook-chain-runner.mjs`, `template_project/.claude/settings.json:60-180`):

| Event | Chain (shipped settings.json) |
|---|---|
| PreToolUse `Read|Grep|Glob` | sensitive-data-guard.mjs (:67) |
| PreToolUse `Edit|Write` | protect-files.sh → stale-spec-guard.sh → pre-edit-backup.sh → skill-router.sh → handoff-model-guard.sh → context-hardcap-gate.sh (:77) |
| PreToolUse `Bash` | auto-allow-bash.sh → block-dangerous.mjs → sensitive-data-guard.mjs → handoff-model-guard.sh → context-hardcap-gate.sh → verification-guard.sh (:87) |
| PostToolUse `Read|Grep|Glob` | record-execution.mjs (:99) |
| PostToolUse `Edit|Write` | post-edit-verify.sh → record-execution.mjs → task-watchdog.sh (:109) |
| PostToolUse `Bash` | compress-output.sh → record-execution.mjs (:119) |
| UserPromptSubmit | sensitive-data-guard.mjs → skill-router.sh → vision-router.sh → context-window-guard.sh (:130) |
| Stop | completion-gate.sh (:141) |
| PreCompact | reinject-context.sh (:152) |
| SessionStart | project-important.sh → auto-prune-bash.sh → reset-compact-pressure.sh → handoff-resume.sh (:163) |
| SessionEnd | session-episode.sh (:174) |

omp bridge mapping — `template_project/.omp/hooks/pre/ukit-bridge.js:39-72 HOOK_EVENT_MAP`: `tool_call` → PreToolUse chains (tool names normalized by `TOOL_NAME_MAP` :74-91, incl. `eval→Bash`); `tool_result` → PostToolUse chains; `before_agent_start` → UserPromptSubmit chain; `session.compacting`/`session_compact` → reinject-context; `session_start` → SessionStart chain; `session_stop` → Stop gate (in-proc, runSessionStop :994-1144) then session-episode chain on released stops only (:1122). Registration: `hook(pi)` :1151-1168 subscribes to 7 omp events. Fail-closed/advisory script classes: `FAIL_CLOSED_SCRIPTS` :106-117, `ADVISORY_SCRIPTS` :119-138; transient-infra stderr demotion `TRANSIENT_INFRA_STDERR_RE` :164; telemetry redaction `SECRET_SHAPE_PATTERNS` :182-190; bridge stamps `UKIT_HARNESS=omp` (:37).

Codex: no hook surface — `hostCapabilities.yaml:23` `hooks: unknown`, `engineConformance.yaml:19` `no PreToolUse hook surface; deny rules are advisory text in AGENTS.md/settings`. `.codex/settings.json` carries config only (profile, indexCache, skillRouter policy keys, orchestration contracts — `template_project/.codex/settings.json:1-365`), no executable registrations.

### 4. Execution ledger

Writer: `record-execution.mjs` (PostToolUse chains) → `ledger.recordExecutionReceipt` (`template_project/.claude/hooks/record-execution.mjs:68-75`) → `execution-ledger.mjs` → `.ukit/storage/cache/exec-ledger/*.json` (ingest.js:53 `EXEC_LEDGER_DIR_REL`). Per-session file identity: `sessionIdentity` (execution-ledger.mjs:80-92). Route-side writers: `route-task.mjs` `recordLedgerEvent` (:2257) and `appendDecisionReceipt` (:2095). Reader: `stop-coordinator.mjs` spawns the ledger evaluator (`evaluateCompletionPolicy`, stop-coordinator.mjs:58) / ledger internal reads router state (execution-ledger.mjs:286 reads `.claude/ukit/skill-router-state.json`); omp in-proc readers `readRouteState`/`readExecutionLedger` (ukit-bridge.js:17-18, :1065-1066).

### 5. Verification / completion gate

`completion-gate.sh` (Stop, Claude Code) → `stop-coordinator.mjs --evaluate-stop` → ordered merge of two evaluators: completion policy via ledger (`evaluateCompletion` export) + handoff cursor lane (`evaluateHandoffCursor` reads `docs/AI_HANDOFF/RUN.md`/`INDEX.md`, stop-coordinator.mjs:637-689) — dedupe window + crash-streak fail-closed release (completion-gate.sh:103-130; VIBECODE caps in execution-ledger.mjs:30-41). Bash-side verification enforcement: `verification-guard.sh` ("enforce routed verification execution policy so AI stays index-first", header line 2). omp: same evaluators in-proc via `runSessionStop` (ukit-bridge.js:1066-1131). Codex: none — `engineConformance.yaml:25` "no Stop hook; completionEvidence is advisory in .codex/README.md".

### 6. Telemetry

Two lanes:
- **Hook latency lane** (installed): `hook-telemetry.sh`/`.mjs` armed inside hook scripts (e.g. skill-router.sh:9-11, reinject-context.sh:20-32, session-episode.sh:45-58); rows → `.ukit/storage/cache/hook-latency/*.jsonl` (ingest.js:51). Chain-level timing inside `hook-chain-runner.mjs` (:12 `recordHookTiming`).
- **Observability recorder lane** (package): `emit/lifecycle.js getRecorder` → segments under `.ukit/storage/observability/segments/` (lifecycle.js:91-98); stage ladder `rollout.js:42-51` (off→shadow→canary→default; default config `observability.stage: "default"`, template_project/ukit/storage/config.json:827-829). Collect: `ukit telemetry collect` → `ingestStoredTelemetry` (src/cli/commands/telemetry.js:216 → adapters/ingest.js) joining hook-latency + route-audit↔exec-ledger + rollout-receipts + retriever-lanes (ingest.js:3-17); same step inside self-improve (`src/learning/selfImprove.js` step 6, header :21-22). Live-emit producers exist (`agentRuntime/telemetry.js` emitSpanRecord called by supervisor.js:147-157, adapters.js:220-247, diagnostics.js:293-338; `memoryEmit.js`) but `startLifecycle` has **no production caller** — grep over src/ + template_project/ + scripts/ returns only its definition and `tests/core/observability/lifecycle.test.js`. Interval/exit flush therefore never runs in production; only `ukit telemetry collect`/`feedback`/`self-improve` flush via their own recorder instances.

### 7. Memory

Write: `session-episode.sh` (SessionEnd) → spawns `ukit memory episode` via CLI locator (session-episode.sh:119-146, gated on `learning.episodes.autoWrite` = true in default config :356-358) → `src/cli/commands/memory.js:907` → `src/core/memory/episodes.js` (`backfillEpisodes`, one episode per exec-ledger file, deduped by ledgerKey). Read/inject: `reinject-context.mjs` (PreCompact; memory-policy/freshness/stage imports reinject-context.mjs:28-32, resumes C10 run record :80-110); `ukit memory recall` for agents (memory.js:867); memoryV2 stages all `default` (config.json:310-333). omp: same via `session_stop` → `runSessionEpisodeChain` (ukit-bridge.js:991, fires only on released stops). Codex: no session-end surface; episode write only via self-improve's `episodes` backfill step, itself reached only if `route-task.mjs` was invoked (instruction-mediated).

### 8. Self-improve

Trigger: `self-improve-trigger.mjs triggerSelfImprove` (:61-84) — detached spawn `ukit self-improve --if-due --quiet` via `resolveCliLocator` (:41-50, validates cli.json against `@ngockhoale/ukit` package name). Called from `session-episode.sh:151` (Claude Code SessionEnd, omp session_stop) and `route-task.mjs:1732-1733` (Codex path — comment at :1727). Rate limit 10 min (`MIN_INTERVAL_MS` :27). Pipeline: `src/learning/selfImprove.js` — steps episodes / diagnostics / vmShadow / tuning / proposals / telemetry collect / codeProposals (:9-27); tuning auto-apply `learning.tuning.applyMode: "auto"` (config.json:360-363); codeProposals writes AUTO-* task files only (never code/commits, :23-27).

### 9. Decision plane (unic-decision)

Shipped mirror path: `route-task.mjs runRouteDecisionShadow` (:2019-2112) spawns `unic-decision.mjs` (protocol mirror of `src/decision/protocol.js`, endpoint resolution mirror of `gatewayProbe.js`; gateway env→`~/.ukit/storage/gatewayDecision.json`→`~/.claude/settings.json`, unic-decision.mjs:313-370, default `https://openai.unicjsc.com` :341) when `decisionPlane` stage ≠ off — default config `decisionPlane.enabled: true, stage: "default"` (config.json:100-138; empty `families` inherits global). Receipt → `routeSummary.decisionPlane` + `decisions.tsv`. Review lane: `review-verdict.mjs` (mirror of `src/decision/reviewVerdict.js`) invoked by agent/command docs (`code-reviewer.md:63`, `handoff-review.md:148`, `handoff-fullstack.md:579`) when `decisionPlane.families.review.stage` ≠ off; deterministic severity fallback stays authoritative. Canonical `src/decision/*`: `shadow.js` reached via `src/index/taskRouting.js:812` (`ukit index route` maintainer CLI, indexTools.js:188); `runtimeDecide.js`/`runtimeScheduler.js`/`runtimeFilter.js` consumed only by `agentRuntime/vmEngine.js` shadow paths.

### 10. Agent-VM / decisionRuntime (shadow plane)

`decisionRuntime.*` stages all `shadow` except `diagnostics: default` (config.json:390-424). `ukit vm` subcommands list/show/status/shadow-run/evidence (src/cli/commands/vm.js:34-36; stage-gated, refuses at 'off' :71). Live-path producers (`supervisor.js`, `contract.js`, `eventStore.js`, `adapters.js`, `completionGate.js`, `liveness.js`, `recovery.js`, `promotion.js`, `qualityComparison.js`, `resourcePolicy.js`) have no caller reachable from any `src/cli/commands/*.js` path other than `shadowRun.js` (deterministic replay; "shadow startFn is a stub", vm.js:3) and the self-improve `vmShadow` step (selfImprove.js:12-14). `src/core/agentRuntime/completionGate.js` callers: `qualityComparison.js` only — it is NOT the Stop gate (that is `stop-coordinator.mjs` + `execution-ledger.mjs --evaluate-stop`).

### 11. Handoff pipeline

Entry: command docs `.claude/commands/ukit/handoff-*.md` (shipped to `template_project/.claude/commands/ukit/`; repo's own `.claude/commands/ukit/handoff-fullstack.md`). Runtime state: `docs/AI_HANDOFF/{RUN,INDEX}.md` + `tasks/TASK-*.md` + `## Progress` milestones. Enforcement seams: `handoff-model-guard.sh` (PreToolUse, tier enforcement), `handoff-resume.sh` (SessionStart), `task-watchdog.sh` (PostToolUse budgets), `stop-coordinator.mjs` handoff-cursor lane (blocks Stop while RUN.md Phase ≠ done/blocked, stop-coordinator.mjs:637+). Review lane: `handoff-review.md`/`code-reviewer.md` invoke `review-panel-aggregate.mjs` (deterministic consensus, shipped twin of `src/core/reviewPanelAggregate.js`) and `review-verdict.mjs`. omp: same files via bridge events (session_start→handoff-resume, session_stop→cursor lane). Codex: docs-only — no hook enforcement; command docs live under `.claude/commands/` which Codex does not natively consume (AGENTS.md references are the only channel).

### 12. Playbooks / misc helpers

`ukit playbook list|show` → `src/core/userPlaybooks.js` (project `.ukit/playbooks` > `~/.ukit/playbooks` > builtin `template_user/playbooks/{bug-fix,issue-implementation}.md`); CLI `resolvePlaybook` has no router caller, BUT the router resolves the same `.ukit/playbooks/*.md` files itself via `resolveWorkflowPolicy` (route-task.mjs:5584; project > user > builtin `WORKFLOW_POLICIES`, emitted as advisory blocks at route-task.mjs:3494). Integration exists; coverage is only the 2 builtin policies (`bug-fix`,`issue-implementation` per WORKFLOW_POLICY_BY_MODE route-task.mjs:163). `src/core/skillProfile.js` → `ukit doctor` only (doctor.js:12). `src/core/gatewayProbe.js` → `ukit doctor` / `ukit install` / `ukit decision` (probe at setup/diagnosis, not the session path). `src/skill/auditSkill.js` → `scripts/skill/audit-skill.mjs` maintainer script. `src/core/experiments/{deliberation,dynamicWorkflow}.js` → self-described "Not wired into route-task; evaluated by fixtures" (headers, deliberation.js:6, dynamicWorkflow.js:9); enabled flags in default config but no production caller.

## Module Status

Columns per spec: `Module | Path | Claude Code | Codex | omp | Evidence`. Every status cell is one enum token; caveats live in Evidence.

| Module | Path | Claude Code | Codex | omp | Evidence |
|---|---|---|---|---|---|
| Install/adapter layer | `src/cli/adapters.js:1-58`, `manifests/platform.full.yaml:1905-2094`, `src/core/runInstallPipeline.js:483` | running-real | running-real | running-real | `resolveOptionalToolKeys` default all three; manifest items multi-codex-*/multi-omp-* `enabledByDefault: true`; observed installed `.claude/` + `.ukit/storage/cache/` dirs in this repo |
| Owner instruction layer | `template_project/{CLAUDE.md,AGENTS.md,.codex/README.md,.omp/{AGENTS.md,RULES.md}}` | running-real | running-real | running-real | `manifests/platform.full.yaml:95-144` (root-claude-md, root-agents-md); `.omp/AGENTS.md:9` `@../AGENTS.md`; `hostCapabilities.yaml:27` codex owner-file `observed` |
| Hook bus | `template_project/.claude/settings.json:60-180`, `runtime/hook-chain-runner.mjs`, `.omp/hooks/pre/ukit-bridge.js:1151` | running-real | docs-only | running-real | Claude: 7 events × chains in settings.json; omp: `HOOK_EVENT_MAP` :39-72 + `hook(pi)` pi.on×7; Codex: `hostCapabilities.yaml:23` hooks `unknown`, `engineConformance.yaml:19` — hook scripts ship under `.codex/ukit` symlink but nothing invokes them |
| Prompt router (hook path) | `.claude/hooks/skill-router.sh` | running-real | coded-not-wired | running-real | Claude UserPromptSubmit+PreToolUse Edit|Write (:130,:77); omp `before_agent_start`+`tool_call` (bridge :40-64); writes `.claude/ukit/skill-router-state.json` + `.ukit/storage/cache/route-audit.json` (:137,:2810); Codex: never invoked — no hook surface |
| Helper router (`route-task`) | `.claude/ukit/index/route-task.mjs` | running-real | running-real | running-real | Invocation is instruction-mediated on ALL engines (`AGENTS.md:61`, `.codex/README.md:59`); hook path does not call it (`grep -c route-task skill-router.sh` → 0). Adds rigor/fastPath/resumable/decision-shadow emissions absent from hook router (rigor:0,resumable:0 in skill-router.sh) |
| Agent/subagent selection | `.claude/agents/*.md`, `.omp/agents/*.md`, `.codex/agents` symlink | running-real | unverified | running-real | `hostCapabilities.yaml:12,32,22`: claude subagents `tested` (mappingFingerprint.test.js), omp `tested` (ompAgentParity.test.js), codex `unknown` — no consumer/wiring test exists |
| Guard hooks (protect/stale-spec/block-dangerous/sensitive-data/hardcap/model-guard) | `.claude/hooks/{protect-files,stale-spec-guard,pre-edit-backup,handoff-model-guard,context-hardcap-gate,block-dangerous.mjs,sensitive-data-guard.mjs}` | running-real | coded-not-wired | running-real | settings.json PreToolUse chains :67-91; FAIL_CLOSED set hook-chain-runner.mjs:24-36 + bridge :106-117 (fail-closed parity incl. timeout-stays-closed block-dangerous :153); Codex: deny rules exist only as AGENTS.md/settings text (`engineConformance.yaml:19` degraded) |
| Execution ledger | `.claude/ukit/runtime/execution-ledger.mjs`, `.claude/hooks/record-execution.mjs` | running-real | coded-not-wired | running-real | PostToolUse chains (settings.json:99,109,119) → `recordExecutionReceipt` (record-execution.mjs:68); omp `tool_result` (bridge :59-63); Codex: no PostToolUse — partial events only when route-task.mjs runs (`recordLedgerEvent` route-task.mjs:2257) |
| Completion gate | `.claude/hooks/completion-gate.sh` + `runtime/stop-coordinator.mjs` + ledger `evaluateCompletion` | running-real | coded-not-wired | running-real | Stop hook settings.json:141; coordinator merge (dedupe, handoff-cursor, crash-streak, fail-closed deadline block stop-coordinator.mjs:94-121); omp in-proc `runSessionStop` bridge:994-1144 reusing same evaluators; Codex: `engineConformance.yaml:25` "no Stop hook" |
| Verification guard | `.claude/hooks/verification-guard.sh` | running-real | coded-not-wired | running-real | PreToolUse Bash chain (settings.json:87) + bridge `tool_call.Bash` (:50-57); Codex: no PreToolUse surface |
| Hook-latency telemetry | `.claude/ukit/runtime/hook-telemetry.{sh,mjs}`, chain timing `hook-chain-runner.mjs:12` | running-real | coded-not-wired | running-real | armed inside hooks (skill-router.sh:9-11, session-episode.sh:47-58); rows `.ukit/storage/cache/hook-latency/*.jsonl` (ingest.js:51); Codex: hooks never run |
| Observability emit/ingest | `src/core/observability/{emit,adapters,schema,segments,support,privacy,rollout.js}`, `.ukit/storage/observability/` | running-real | running-real | running-real | Ingest lane real on all engines via `ukit telemetry collect` (telemetry.js:216) + self-improve step 6; BUT live emit is a gap on all engines: `startLifecycle` (emit/lifecycle.js:199) has no production caller (grep → only tests/core/observability/lifecycle.test.js); producers emit into a recorder whose flush interval never arms |
| Resumable run / continuity | `runtime/resumable-run.mjs`, `route-task.mjs emitResumableRun:2212`, `runtime/reinject-context.mjs:80-110` | running-real | running-real | running-real | stage `continuity.resumableRun.stage: default` (config.json:375-379); emit only inside route-task.mjs → same invocation caveat (route-task not on hook path); consume in reinject-context (PreCompact/omp `session.compacting` bridge :65); Codex: writes only if route-task invoked, no auto-reinject surface |
| Memory v2 (write) | `src/core/memory/{storeV2,episodes,...}.js`, `ukit memory episode`, `session-episode.sh` | running-real | coded-not-wired | running-real | SessionEnd → `ukit memory episode` (session-episode.sh:138) via cli locator; omp `session_stop` released path (bridge:991,1122); Codex: no session-end hook — episodes only via self-improve backfill gated on route-task invocation |
| Memory v2 (read/inject) | `reinject-context.mjs`, `ukit memory recall` (memory.js:867), `memory-policy.mjs` | running-real | running-real | running-real | PreCompact + omp `session.compacting`/`session_compact` (bridge:64,869,894); recall is instruction-mediated on all engines (`.codex/README.md:88`); memoryV2 stages `default` (config.json:310-333) |
| Self-improve | `runtime/self-improve-trigger.mjs`, `src/learning/selfImprove.js`, `ukit self-improve` | running-real | running-real | running-real | triggerSelfImprove detached spawn (self-improve-trigger.mjs:61-84, 10-min rate limit) from session-episode.sh:151 and route-task.mjs:1732; Codex lane depends on route-task invocation (instruction-mediated); `learning.selfImprove.enabled: true` default (config.json:364-366) |
| Decision plane — route shadow | `index/unic-decision.mjs`, `route-task.mjs runRouteDecisionShadow:2019`, `src/decision/shadow.js` | running-real | running-real | running-real | `decisionPlane.enabled:true, stage:"default"` (config.json:100-138); spawns unic-decision.mjs (route-task.mjs:2062-2071, timeout cap 3s) → `decisions.tsv` (appendDecisionReceipt:2095); reached ONLY via route-task.mjs on all engines → invocation caveat; canonical `shadow.js` reachable via `ukit index route` (taskRouting.js:812) |
| Decision plane — review verdict | `index/review-verdict.mjs`, `src/decision/reviewVerdict.js` | running-real | unverified | running-real | invoked by `code-reviewer.md:63`, `handoff-review.md:148`, `handoff-fullstack.md:579` when `families.review.stage` ≠ off (inherits `default`); omp agents are real files with same docs (.omp/agents/code-reviewer.md); Codex `.codex/agents` symlink exists but host subagent consumption `unknown` (hostCapabilities.yaml:22) |
| Decision runtime scheduler/filter | `src/decision/{runtimeDecide,runtimeScheduler,runtimeFilter,lease}.js` | coded-not-wired | coded-not-wired | coded-not-wired | consumers: `agentRuntime/vmEngine.js`, `runtimeFilter` self, `decisionAdapter` (read lane) — vmEngine reachable only via shadow-run; `decisionRuntime.*` stages `shadow` (config.json:390-420) so even reached it is replay, not live |
| Agent-VM runtime (supervisor/contract/eventStore/completionGate/liveness/recovery/promotion/qualityComparison/resourcePolicy/diagnostics) | `src/core/agentRuntime/*`, plans in `agentRuntime/plans/` | coded-not-wired | coded-not-wired | coded-not-wired | no caller outside agentRuntime/shadowRun and `ukit vm` (vm.js:29-36); `completionGate.js` ≠ Stop gate — its only consumer is qualityComparison; vmShadow step in self-improve (selfImprove.js:12-14) does exercise `runShadowPlan` per pass → the shadow lane is `running-real` via self-improve, the live lane is not |
| Handoff pipeline | `.claude/commands/ukit/handoff-*.md`, `docs/AI_HANDOFF/*`, `task-watchdog.sh`, `handoff-model-guard.sh`, stop-coordinator handoff lane | running-real | docs-only | running-real | this run is live evidence (RUN.md cursor); omp parity via bridge session events; Codex: task files/docs readable but no enforcement surface (`engineConformance.yaml` degraded cells); slash commands `observed` on omp (hostCapabilities.yaml:36), `unknown` on Codex (:26) |
| Review panel aggregate | `index/review-panel-aggregate.mjs`, `src/core/reviewPanelAggregate.js` | running-real | unverified | running-real | invoked by handoff-review/code-reviewer docs (grep: only those 2 files reference the .mjs); canonical src twin has no production caller besides `ukit`-internal use — grep `reviewPanelAggregate` in src/ → qualityComparison.js only; Codex consumption unverified (no subagent support evidence) |
| Gateway probe | `src/core/gatewayProbe.js` | running-real | running-real | running-real | engine-agnostic maintainer/setup lane: `ukit install`, `ukit doctor`, `ukit decision` (decision.js:23); session-time endpoint resolution lives in `unic-decision.mjs` mirror, not this file |
| Skill audit | `src/skill/auditSkill.js`, `scripts/skill/audit-skill.mjs` | running-real | running-real | running-real | `yarn skill:audit` maintainer lane (package.json); `profileSkills` also used by `ukit doctor` (doctor.js:12); not an agent-session surface on any engine |
| Index/context helpers | `.claude/ukit/index/{query-index,triage,resolve-context,verify-context,refresh-index,build-index}.mjs`, canonical `src/index/*`, `src/cli/commands/{indexTools,code}.js` | running-real | running-real | running-real | instruction-mediated on all engines (AGENTS.md:44-61, .codex/settings.json indexCache blocks :5-49 point at `.codex/ukit/index/*` symlinked); maintainer lane `ukit index route|query|verify` → `src/index/taskRouting.js` (indexTools.js:188) |
| Playbooks | `src/core/userPlaybooks.js`, `template_user/playbooks/*.md`, `ukit playbook` | running-real | running-real | running-real | `ukit playbook list|show` works engine-agnostically; router consumes `.ukit/playbooks/*.md` via `resolveWorkflowPolicy` (route-task.mjs:5584) for the 2 builtin policies — selection is mode-keyed, no open playbook registry |
| Experiments (deliberation, dynamicWorkflow) | `src/core/experiments/*.js`, `experiments.*` config | coded-not-wired | coded-not-wired | coded-not-wired | headers: "Not wired into route-task; evaluated by fixtures" (deliberation.js:6, dynamicWorkflow.js:9); config `experiments.deliberation.enabled:true` (config.json:380-388) but zero production callers (grep src/+template_project/ → runtimeConfig + config only) |
| Compaction pressure / codex soft-handoff | `.claude/hooks/{context-window-guard,context-hardcap-gate,reinject-context,reset-compact-pressure}.sh`, `compact.*`/`codexContext` keys | running-real | config-only | running-real | Claude+omp: hardcap gate enforced fail-closed (settings.json:77,87; bridge FAIL_CLOSED :110), reinject on PreCompact/`session.compacting`; Codex: `codexContext` + `compact.codexContext.*` keys (.codex/settings.json:212-260, `.ukit/storage/config.json` fields) are advisory config — no codex-side process reads them; behavior is instructions only |
| Output compression / input staging | `.claude/hooks/compress-output.sh`, `runtime/{hook-input,hook-payload-store,output-compression,token-utils}.mjs` | running-real | coded-not-wired | running-real | PostToolUse Bash chain (settings.json:119; bridge :62); payload staging used by bridge (`createPayloadReferenceAsync`, ukit-bridge.js:20-25) |

## Per-Engine Findings

### Claude Code
- Most complete surface: 7 hook events × ordered chains via `hook-chain-runner.mjs` (`template_project/.claude/settings.json:60-180`), fail-closed guards + advisory hooks, execution ledger, stop gate with handoff cursor, session episode writer, self-improve trigger. `hostCapabilities.yaml:10-19` all cells `tested`.
- Gaps on this engine: the hook-path router (`skill-router.sh`) lacks the rigor-schema/fastPath/resumable/decision-shadow emissions that exist only in `route-task.mjs` (0 hits for `rigor|resumable|fastPath|decisionPlane` in skill-router.sh); `route-task.mjs` is instruction-mediated, so those fields appear only when the model runs the helper.
- `manifests/engineConformance.yaml:12` claims `routeParity: shared-mirror` — "all engines route through the same route-task.mjs". **Contradiction with source**: Claude Code's production prompt route is `skill-router.sh` (wired in settings.json), which reimplements routing and never calls `route-task.mjs`. Current source wins (SPEC §10): the manifest row is stale for the auto-hook path.

### Codex
- Install layer is real (symlinks + settings + AGENTS.md/README). Everything below the instruction layer is **not wired**: no PreToolUse/PostToolUse/Stop/session hooks (`hostCapabilities.yaml:23-27` hooks/stop-gate/session-start `unknown`; `engineConformance.yaml:19,25,34,40` degraded).
- What still functions: instruction-mediated helper invocations (`route-task.mjs`, `resolve-context.mjs`, `verify-context.mjs`, index tools via `.codex/ukit` symlink, `.codex/README.md:33-63`), skills via `.codex/skills` symlink (`observed`, hostCapabilities.yaml:21), shared `.ukit/storage/` writes when helpers run (route-audit, decisions.tsv, ledger events).
- What does NOT function without model compliance: execution-ledger receipts (no PostToolUse), completion gate (no Stop), all guard hooks (deny = advisory text), hook-latency telemetry, episode writer, auto self-improve (depends on route-task), auto memory reinject.
- `subagents: unknown` (hostCapabilities.yaml:22) — `.codex/agents` is a symlink; whether Codex consumes it is `unverified` in-repo.

### omp
- Full parity through the extension bridge: `ukit-bridge.js` maps `tool_call`/`tool_result`/`before_agent_start`/`session.compacting`/`session_compact`/`session_start`/`session_stop` → the same `.claude/hooks/*` scripts + the same stop-coordinator evaluators in-proc (`ukit-bridge.js:39-72,994-1144,1151-1168`). `UKIT_HARNESS=omp` stamped for ledger receipts (:37). `hostCapabilities.yaml:30-39`: hooks/subagents/session-start/stop-gate `tested`.
- Differences: no `session_end` event — episode writer fires inside released `session_stop` only (bridge:1122, comment :67-71); `session.compacting` covers PreCompact; `ask` verdicts degrade to block (:1156-1159); transient-infra failures degrade to warnings (:164); `memory.backend: off` deliberately (.omp/config.yml:124-125); `approvalMode: yolo` + bash deny patterns replace interactive permission prompts (.omp/config.yml:52-117).
- Same router caveat as Claude Code: `before_agent_start` → `skill-router.sh`, not `route-task.mjs`.

## Engine-neutral gaps (all three engines)

1. `src/core/agentRuntime/*` live path — `coded-not-wired`: no CLI/hook caller reaches `supervisor.js`/`vmEngine.js` live; only `runShadowPlan` (src/cli/commands/vm.js:32) and self-improve's vmShadow step touch it. `startLifecycle` (emit/lifecycle.js:199) has zero production callers → no interval/exit flush exists in production; telemetry lands only through `collect`/self-improve.
2. `src/decision/{runtimeDecide,runtimeScheduler,runtimeFilter,lease}.js` — `coded-not-wired` for production (shadow/fixture consumers only).
3. `src/core/experiments/*` — `coded-not-wired` by design ("evaluated by fixtures").
4. `ukit playbook` — the file mechanism IS router-wired via `resolveWorkflowPolicy` (route-task.mjs:5584,5584→3494), but only the two builtin workflow policies are reachable; no playbook registry/router key maps arbitrary playbook IDs, and intake does not auto-consume new playbook files.
5. Router split-brain: `skill-router.sh` (auto path) vs `route-task.mjs` (instruction path) diverge; newer route schema fields only exist on the helper path.

## Config snapshot (redacted)

Installed `.ukit/storage/config.json` is absent in this fresh worktree (`ls .ukit` → only `storage/cache/tee/` harness logs; `.ukit/` is gitignored, written by `ukit install` from `template_project/ukit/storage/config.json`). Shipped defaults observed there: `observability.stage: "default"` (:827-829), `decisionPlane.enabled: true, stage: "default"` (:100-138), `decisionRuntime.*: "shadow"` except `diagnostics: "default"` (:390-424), `routing.{routeSchema,rigor,fastPath,escalation}.stage: "default"` (:86-99), `memoryV2.*: "default"`, `learning.selfImprove.enabled: true` (:364-366), `continuity.resumableRun.stage: "default"` (:375-379), `experiments.{deliberation,dynamicWorkflow}.enabled: true` (:380-388). No credential-shaped values present in the template (gateway key resolution is env/`~/.ukit/storage/gatewayDecision.json`-side, unic-decision.mjs:336-338).

## Owner directives (received mid-task, 2026-09-27) — implications for gated/manual surfaces

Two owner directives arrived during this audit. Both are recorded here as addenda; they constrain downstream docs (gap analysis / arch spec / roadmap) without changing the measured statuses above.

### D-A. "Everything ON by default — UKit has no user-facing settings"

Directive: whatever ships must work enabled-out-of-the-box; users will not tune config. Modules/stages currently gated behind flags or shadow mode that would need a default-on promotion plan (with an evidence gate) under this directive:

| Gated surface | Current gate (anchor) | What default-on promotion needs |
|---|---|---|
| `decisionRuntime.*` live lane (contract, supervisor, scheduler, vm, adapters, context, completion, quality, promotion, resourcePolicy) | `stage: "shadow"` ×10 in `.ukit/storage/config.json` (`template_project/ukit/storage/config.json:390-424`); `ukit vm` refuses at off (src/cli/commands/vm.js:71) | Evidence-gate path already exists: `agentRuntime/promotion.js` + `ukit vm evidence` verdicts (vm.js:189) — promote shadow→canary→default per family only after evidence records pass promote() thresholds; no live caller exists yet (coded-not-wired, see Module Status) so default-on is meaningless until a production entry point is wired |
| `decisionPlane.families.*` | `families: {}` inherits global `"default"` (config.json:138) — already default-on for route/review/resume/verify questions; `route-task.mjs:1932-1935` skips only families resolved 'off' | Already ON for the four shipped question families; the real gap is invocation coverage (route-task not on the hook path), not the flag |
| `observability.stage` | `"default"` shipped (config.json:827-829); seams `SEAM_MIN_STAGE` recorder/analytics shadow, projector canary, evaluation default (`src/core/observability/rollout.js:44-51`) | Stage is already "default" globally; the gap is `startLifecycle` having no production caller (emit/lifecycle.js:199) — promotion = wiring a caller, not a flag flip |
| `routing.{routeSchema,rigor,fastPath,escalation}` | all `"default"` (config.json:86-99) — but only emitted by route-task.mjs (helper path), absent from skill-router.sh (0 hits for `rigor`/`fastPath`) | Default-on requires unifying the two router implementations or moving the emissions into the hook path |
| `memoryV2.{eligibility,writer,index,decision}` | all `"default"` (config.json:310-333) | Already ON; note the *approval* gate below |
| `continuity.resumableRun` | `"default"` (config.json:375-379) | Emit side gated by route-task invocation; consume side (reinject-context.mjs:80-110) already live on Claude Code + omp |
| `experiments.{deliberation,dynamicWorkflow}` | `enabled: true` (config.json:380-388) but "not wired into route-task; evaluated by fixtures" (deliberation.js:6, dynamicWorkflow.js:9) | Flag is ON but the seam has no production caller — coded-not-wired; a promotion plan needs an invocation surface first |
| `learning.candidates`/`learning.overlays` | `stage: "default"` (config.json:367-373) | Already ON for candidate mining/overlay application |
| `learning.tuning.applyMode: "auto"` | `auto` shipped (config.json:360-363); tuned.json clamps + 24h cooldown (selfImprove.js:57-58) | Already ON and self-governing; this IS the model for "on by default with evidence gates" |

General implication: UKit's stage ladder (`off→shadow→canary→default`) is the promotion mechanism; "ON by default" maps to shipping new seams at `stage:"default"` only after their shadow/canary evidence gate passes — the roadmap must name that evidence gate per seam rather than default-off-ing.

### D-B. "UKit must be the decision-maker" — decision points currently delegated/manual

Directive: routing depth, verification depth, playbook selection, model-role choice, review/cross-check decisions are decided by UKit from signals+policy — never by asking the user. Safe bound: model proposes within a code-allowed set; authorization stays deterministic. Places where a decision is currently user-delegated or manual:

| Decision point | Current state (anchor) | Gap vs directive |
|---|---|---|
| Playbook selection | router consumes playbook files via `resolveWorkflowPolicy` (route-task.mjs:5584) but only through `WORKFLOW_POLICY_BY_MODE`'s fixed mode→policy map (route-task.mjs:163); `userPlaybooks.js` CLI path has no router caller | Extending beyond 2 builtins needs registry/route-key expansion inside route-task — mechanism exists, catalog does not |
| Route/verification depth on hook path | `skill-router.sh` emits executionMode + verificationPolicy hints (advisory stdout); actual depth enforcement is `verification-guard.sh` (fail-advisory) and `context-hardcap-gate.sh` (fail-closed) | Depth decision exists but newer rigor/fastPath fields never reach the hook path (split-brain above) |
| `route-task.mjs` invocation itself | instruction-mediated on all engines (`AGENTS.md:61`) — the model chooses whether to run the richer router | The "which router runs" decision is model discretion, not deterministic UKit policy |
| Model-role choice in handoff | `handoff-model-guard.sh` enforces tier contract once chosen; `orchestration.orchestratorModel: "claude-sonnet-5"` is a static default (config.json:151-153); `.omp/config.yml modelRoles` static map | Role→model binding is fixed config + guard enforcement; no per-task measured-reliability selection exists (route-task emits `modelTier` recommendations — route-task.mjs:86 — but the assignment is still static) |
| `ukit memory approve|reject` | manual promotion of PENDING pattern candidates (memory.js:770-786); `memoryV2.promotion.episodeToRuleRequiresApproval: true` (config.json:314-316) | Human approval gate is deliberate safety; under "decision-maker" the proposal/rank could be policy-driven with approval kept deterministic, or auto-approve inside a bounded allowlist — needs a decision, recorded for downstream tasks |
| Codex broad-verification ask | `.codex/settings.json:146` `askBeforeBroadVerificationWithoutRelatedTests: true` | The only shipped "ask the user" policy key found; under the directive this becomes a policy rule (risk-based), not a question |
| `autonomy.level` | `.ukit/storage/config.json:4-8` `balanced` default; affects verification/delegation policy (`affectVerification/affectDelegation: true`) | Already the policy surface; directive implies the level selection itself should be UKit's, not user's — but no code currently changes it automatically |
| Install-time tool selection | `--tools=` flag (adapters.js:74) defaults all three; `ukit install` prompts (`install.js` promptYesNo :116) only for destructive overwrite confirmations | Prompts exist only for destructive decisions — that authorization boundary SHOULD stay per the safety bound |
| Review/cross-check invocation | `handoff-review.md`/`code-reviewer.md` invoke `review-verdict.mjs` + `review-panel-aggregate.mjs` per fixed policy in the command docs (deterministic severity aggregate stays authoritative, handoff-fullstack.md:579) | Review trigger is doc-prescribed, not signal-driven; no "is another round needed" evaluator exists — the gap the review-decision-policy mechanism targets |

Safety boundary already in source: `decisionPlane` shadow receipts never rewrite route fields (route-task.mjs:1875-1877 "Deterministic policy stays authoritative"); `review-verdict.mjs` falls back to deterministic verdicts (:29-31); block-dangerous/protect-files stay deterministic fail-closed regardless of model output (hook-chain-runner.mjs:24-36). These are the anchors for "model proposes within code-allowed set; authorization stays deterministic."
