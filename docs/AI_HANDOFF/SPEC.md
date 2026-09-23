# SPEC — C52: ship remaining pstack work (M04.1, M04.2, M05.2-rescope, M06.1, M06.2, M07 UNIC Decision Agent)

> Cycle C52 · 2026-09-23 · Base: main
> Authoritative user decisions (2026-09-23): (1) ship every deferred item — the keep-deferred program-gate verdict is overridden; (2) M07 is the real Decision Agent per `docs/pstack/UNIC_DECISION_SPEC.md` against the UNIC Laya typed-decision API — NOT the deterministic decision-table-v2. Credentials via env indirection only; never a literal key in repo.
> Normative sources: `docs/pstack/UNIC_DECISION_SPEC.md` (M07 protocol), `docs/pstack/CONTRACTS.md` (C07/C09–C17), `docs/pstack/roadmaps/M04|M05|M06|M07-*.md`, `docs/pstack/V3_RESHAPE.md` §5/§6.

## 1. Problem and context

The v3 reshape (C46–C49) shipped the deterministic core and deferred M04.1, M04.2, the M05.2 rescope remainder, M06, and cut M07 to a deterministic table. The user has now ordered all of it shipped in one cycle, with M07 reinstated as a real typed-decision client.

Existing owners to extend (never duplicate):

- `src/index/taskRouting.js` — route/riskFloor/fastPath/decision-table-v2 (`resolveModelTier` in `src/core/executionContracts.js` stays as the deterministic fallback path).
- `template_project/.claude/ukit/index/route-task.mjs` — installed router mirror (standalone, cannot import `src/`); `.claude/ukit/index/route-task.mjs` is its byte-synced installed copy.
- `template_project/.claude/ukit/runtime/execution-ledger.mjs` — typed verdicts, `decisions.tsv` (`appendDecision`), fail-closed lock/journal protocol, `readResumableExecution`.
- `template_project/.claude/ukit/runtime/reinject-context.mjs` — compaction reinjection surface.
- `src/core/gatewayProbe.js` — `resolveGatewayBaseUrl({projectRoot, homeDir, env})` and `resolveGatewayApiKey({projectRoot, homeDir, env})` → `{ value, source }` where source ∈ `ANTHROPIC_AUTH_TOKEN` (→ `Authorization: Bearer`) | `ANTHROPIC_API_KEY` (→ `x-api-key`).
- `template_project/.claude/ukit/index/unic-gateway.mjs` — `detectUnicGateway()` UNIC detection (Anthropic-side; intentionally ignores `OPENAI_BASE_URL`).
- `src/core/runtimeConfig.js` — `buildDefaultRuntimeConfig()`, stage-key validation (`VALID_ROUTE_STAGES`), `routing.*` stage keys.
- `src/core/memory/{store,storeV2,records}.js` — memoryV2 records, `proposePatternCandidate`/`resolvePatternCandidate` manual promotion flow.
- `manifests/engineConformance.yaml` + `docs/ENGINE_CONFORMANCE.md` + `tests/consistency/engineConformance.test.js` — M05.2 conformance matrix (classes × hosts, support ∈ enforced|degraded|advisory).
- Stage keys already shipped: `routing.routeSchema|rigor|fastPath|escalation.stage` ∈ `off|shadow|canary|default`, absence = `off`.

## 2. Goals

- M07: a real, offline-testable typed-decision adapter (`src/decision/`) + registry + mandatory-preflight machinery + shadow mode + CI coverage guard (allowlisted audit) + installed mirror CLI — all behind `decisionPlane.stage` default `off`, deterministic fallback everywhere.
- M04.1: versioned compact resumable run record (C10) persisted through the ledger's fail-closed write path; resume validates source/index freshness and resumes the next valid block.
- M04.2: learning candidates (C11) from repeated corrections/suppressions/escalations; delta overlays with base-version checks; manual promotion only; clean rollback.
- M05.2-rescope remainder: conformance matrix extended to the new C52 mechanisms + promotion-evidence recording.
- M06.1/M06.2: Arena/Swarm/smart-judge and bounded dynamic-workflow experiments, disabled-by-default, isolated, with net-gain verdict instrumentation.

## 3. Non-goals

- No live-network requirement in CI: all M07 tests run offline against a deterministic fake transport; live probe is opt-in (`UKIT_DECISION_LIVE_PROBE=1`) and never required.
- No promotion of any stage past `off`/`shadow` in this cycle; no default behavior change for end users.
- No second router/verifier/evidence store/memory engine; no `~/.ukit` cross-project hierarchy; no auto-promotion of learning candidates; no program orchestration engine (M06.2 stays an experiment module).
- No literal API keys, no state text/prompts/source in receipts or telemetry.
- No npm release in this cycle (no version bump requested).

## 4. User journeys

- Maintainer (offline dev): runs `yarn test` — all new behavior verified via fixtures/fake transport; `decisionPlane.stage=off` → zero outbound calls, byte-identical routes.
- Operator (UNIC gateway configured): sets `decisionPlane.stage=shadow` → route-task emits identical route text plus a redacted shadow receipt line in `decisions.tsv`; outage → deterministic fallback, one bounded diagnostic.
- Maintainer (resume): interrupts a mutating run, compacts, resumes → `resumable-run.mjs` record restores phase/nextAction/hypotheses without rereading master docs; source change → selective invalidation.
- Maintainer (learning): repeated correction across sessions → candidate appears in `listPendingPatternCandidates`-style listing with scope/conflict metadata; approve → delta overlay applied; disable → base policy restored.
- Reviewer: `node scripts/audit/decision-coverage.mjs` exits 0 with the committed allowlist; a new unregistered consequential decision fails the audit.

## 5. Functional requirements

### M07 — UNIC Decision Agent (`decisionPlane.*`)

- FR-001: `src/decision/protocol.js` — pure encoders/decoders. `encodeQuestion({decisionKey, kind, instruction, candidates})` → OpenAI `tools[]` item (`choice`→string enum, `noul`→boolean, `score`→integer w/ legend in description); `parseBatchResponse(response, questions)` → `DecisionBatchResult` (C14) parsing `choices[0].message.tool_calls[].function.arguments` exactly once; NEVER dispatches/executes a call, never feeds a tool result back. Invalid/missing/duplicate/out-of-enum/non-finite answers invalidate only their question.
  - Given: a well-formed fixture response · When: parse · Then: normalized answers `{decisionKey, kind, value, probabilities, confidence, actProbability, calibration, validationStatus}`.
  - Error: malformed JSON in `arguments` → that answer `validationStatus:'invalid'`, `fallbackCode:'malformed-arguments'`; batch status `partial`.
- FR-002: `src/decision/statePacket.js` — `buildStatePacket(fields)` → C13 state packet (`stateVersion:1`, short stable codes only); `estimateTokens(packet)` deterministic estimator + byte backstop; `assertStateBudget(packet, languageClass)` → throws `state-too-large` over 1024 (multilingual/unknown) / 512 (english) tokens; `redactStatePacket` runs the sensitive-value gate before serialization — positive detection → `blocked-sensitive`.
- FR-003: `src/decision/client.js` — `createDecisionClient({config, transport, now})` → `{ requestBatch(batch), healthProbe(), circuitState() }`. Resolves endpoint via `resolveGatewayBaseUrl` + `resolveGatewayApiKey` (env indirection only); posts to `<baseUrl>/v1/chat/completions`; auth header by key source (`ANTHROPIC_AUTH_TOKEN`→Bearer, `ANTHROPIC_API_KEY`→`x-api-key`); `model` = resolved checkpoint. Typed outcomes: `accepted|abstained|invalid|unavailable|timeout|blocked-sensitive|unsupported`. Bounded same-request retry only for transient failures within `deadlineMs`; circuit breaker (bounded failure count + cooldown from config) short-circuits to `unavailable`. Default `transport` = `fetch`; tests inject a fake.
- FR-004: checkpoint resolution — `resolveCheckpoint(languageClass, config)`: `multilingual|unknown`→`unic-decision/laya-multilingual`; `english`→`unic-decision/laya` ONLY when `classifyLanguage(text)` proves all-English (deterministic: Vietnamese diacritics / non-ASCII letter detection); `unic-decision/auto` when unclassifiable. The English checkpoint MUST NOT receive Vietnamese/mixed state.
- FR-005: `src/decision/registry.js` — decision catalog (C17): `registerDecision(entry)`, `getDecision(key)`, `listDecisions({family,stage})`, `validateRegistry()` (unique keys, schema versions, required fields). Ships the initial catalog: `preflight.execution-lane.v1`, `preflight.model-role.v1`, `preflight.reasoning-effort.v1`, `preflight.rigor.v1`, `preflight.capabilities.v1`, `preflight.verification-depth.v1`, `preflight.lease.v1` (family `preflight`, owner `taskRouting`), plus `route.intent-kind.v1`, `route.rigor.v1`, `capability.impact.v1`, `verify.depth.v1`, `resume.next-action.v1`, `learn.candidate-class.v1` registered to their existing owners.
- FR-006: `src/decision/preflight.js` — `buildPreflightBatch({route, hostCapabilities, config})` → atomic C13 batch (lane, modelRole, reasoningEffort, rigor, capabilities, verificationDepth, lease ∈ `{1,2,5,10}`); `validatePreflightAnswers(answers, {hostCapabilities, riskFloor})` → cross-field check (model supports effort; bundle atomic — never half-applied); `applyPreflight(bundle)` → `decide→validate→apply→capture→acknowledge→receipt` order; a suggestion is never `applied` without host acknowledgement (advisory hosts → `confirmation:'adapter-applied'`).
- FR-007: `src/decision/lease.js` — `createLease(granted, unit)`, `consumeLease(lease)`, `invalidateLease(lease, code)`; invalidation codes: `new-input|tool-failure|model-change|lane-change|manual-override|risk-floor-change|contradictory-evidence|source-revision|config-revision|phase-boundary`. `cacheEpoch` record (C16): `pre-lane|native-cache-safe|new-epoch` change modes; unsafe mid-epoch change → close epoch + fresh preflight.
- FR-008: stage gating — `decisionPlane.stage` + per-family `decisionPlane.families.<family>.stage` ∈ `off|shadow|canary|default` (absence=`off`). `off`: zero outbound calls, zero route-text change. `shadow`: adapter runs, receipt recorded, deterministic policy stays authoritative. `canary`: preflight answers applied only after deterministic candidate/host/floor validation; fallback = decision-table-v2 (`resolveModelTier`) + current deterministic route. Global `decisionPlane.enabled=false` = emergency disable.
- FR-009: `src/decision/shadow.js` — `runShadowDecisions({route, config, transport})` → compares agent answers vs deterministic baseline, emits redacted receipt `{decisionKeys, probabilityBands, outcomeClass, checkpoint, latencyClass, fallbackCode, agreement}` — never state text/prompts/secrets. Wired into `deriveTaskRoute`/`buildRouteSummary` behind stage≠off with `deadlineMs` budget; any failure → silent fallback (shadow) or baseline (canary).
- FR-010: `scripts/audit/decision-coverage.mjs` — CI coverage guard (allowlisted audit, M07.2 posture). Discovery convention (deterministic, no invented semantics):
  - **Scan set (fixed):** `src/index/taskRouting.js`, `src/core/executionContracts.js`, `src/decision/*.js`, `template_project/.claude/ukit/index/route-task.mjs`.
  - **Heuristic:** a consequential decision point is (a) any exported function named `/^(derive|resolve|select|choose|decide)[A-Z]/` whose body returns a value drawn from a ≥2-member choice set (a `Set`/`Object.freeze([...])` constant, a lookup table, or a `switch`/`?:` over ≥2 string literals), OR (b) any site carrying a `// @decision-point <key>` annotation.
  - **Coverage rule:** a discovered point is covered iff its key has a `DECISION_REGISTRY` entry OR an allowlist entry. Point key = the `@decision-point` key when annotated, else `<basename>:<functionName>`.
  - **Allowlist:** `docs/pstack/decision-coverage-allowlist.json` — `[{"key":"<pointKey>","reason":"deterministic|delegated|out-of-scope","owner":"<file>"}]`; an entry is valid only with a non-empty `reason` from the enum.
  - **Result:** exit 0 when every discovered point is covered; exit 1 printing each uncovered key. Reports only this cycle — does not yet block promotion.
- FR-011: installed mirror — `template_project/.claude/ukit/index/unic-decision.mjs`: standalone CLI (`--health-probe`, `--fixture <path>` for offline fixture replay, default reads batch JSON on stdin) duplicating protocol parse/serialize (parity-tested), reusing `unic-gateway.mjs` detection conventions; synced to `.claude/ukit/index/unic-decision.mjs`. No route-task behavior change when stage=off.

### M04.1 — compact resumable state (`continuity.resumableRun.stage`)

- FR-012: `template_project/.claude/ukit/runtime/resumable-run.mjs` (template-native, like `execution-ledger.mjs`; synced to `.claude/ukit/runtime/`) — C10 record: `{schemaVersion:1, taskId, taskBoundary, route:{routeVersion,mode,rigor,contractVersion}, budget:{policyVersion,consumed,remaining}, workflow:{workflowId,workflowVersion,phase,completedBlocks}, invariants[], hypotheses[], decisions[], evidenceRefs[], escalationHistory[], unresolvedFailures[], nextAction, sourceSnapshot}`. `validateResumableRun(record)` → `{valid,errors}`; bounded arrays (hypotheses ≤8, decisions ≤12, evidenceRefs ≤24, escalationHistory ≤8); redacted (no prompts/source/secrets).
- FR-013: persistence — writes go through `recordLedgerEvent`-equivalent fail-closed lock/journal discipline (async lock, bounded deadline, journal on timeout — never unlocked write); storage `.ukit/storage/runs/<safeTaskId>.json`, atomic tmp+rename; dual-read: unknown/newer fields ignored, previous schema readable.
- FR-014: resume — `readResumableRun(projectRoot, {taskId, sourceFingerprint})` → `{status:'fresh'|'stale'|'invalid'|'absent', record}`; `sourceSnapshot` = source/index fingerprints (not file copies); material source/index/config change → `stale` + selective invalidation of dependent plans/receipts only; corrupt → `invalid` + one concrete warning; new explicit task boundary → reset.
- FR-015: wiring — `route-task.mjs` emits/updates the record at route finalize (stage≠off); `reinject-context.mjs` consumes it on compaction resume (same logical record, no second format); `execution-ledger.mjs` gains a `resumable-run` journal event type. Stage key `continuity.resumableRun.stage`, absence=`off`.

### M04.2 — candidate learning + delta overlays (`learning.*`)

- FR-016: `src/core/memory/learningCandidates.js` — `observeLearningSignal(projectRoot, signal)` normalizes repeated corrections/suppressions/escalations/verification-gaps into observations; `maybeCreateCandidate(projectRoot)` promotes observation→`LearningCandidate` (C11) only after configured recurrence (`learning.candidates.minOccurrences`, default 3) AND cross-session evidence; scope classification `session|project|user` conservative (session signals never leak to project/user); conflict detection prefers conditional refinement.
- FR-017: `src/core/memory/deltaOverlays.js` — `DeltaOverlay` (C11): `{overlayVersion:1, id, scope, baseContract, baseVersion, condition, operations[], evidenceRefs[], enabled}`; operations ∈ `insert|suppress|replace-field` on narrow policy fields only — never a full workflow copy; `validateOverlay`, `applyOverlay(base, overlay)` → patched view; base-version mismatch → `conflict` status + rebase review, never silent apply; `rollbackOverlay` removes the delta restoring base.
- FR-018: promotion stays manual — candidates integrate with the existing `proposePatternCandidate`/`resolvePatternCandidate` flow (status `proposed|approved|rejected|expired`); stable runtime policy NEVER reads unapproved candidates; project constraints outrank user preferences; machine capabilities are detected truth, not learned. Stage keys `learning.candidates.stage`, `learning.overlays.stage` (default `off`; candidates report-only at `shadow`).

### M05.2-rescope remainder — conformance + promotion evidence

- FR-019: extend `manifests/engineConformance.yaml` + `docs/ENGINE_CONFORMANCE.md` + `tests/consistency/engineConformance.test.js`: add C52 mechanisms (`decision-plane-preflight`, `resumable-run-state`, `learning-overlays`, `experiment-flags`) as rows under the correct class (mostly `advisory`/`state-checked`), each host marked `enforced|degraded|advisory` with evidence or a degradation note — "same logical route + same completion semantics where the host supports blocking; documented degradation elsewhere".
- FR-020: promotion-evidence recording — manifest gains an optional `promotionEvidence` map per mechanism `{stage, evaluatedAt, verdict, evidenceRef}`; validator accepts and shape-checks it; verdicts recorded for C52 items (initial: `stage:'off'`, `verdict:'not-evaluated'`).

### M06 — experiments (`experiments.*`, disabled-by-default)

- FR-021: `src/core/experiments/deliberation.js` — `evaluateArenaActivation(route)` (fires only when ≥2 materially different viable architectures + budget allows; suppressed on precedent/reversible/cosmetic), `runArena({candidates, rubric, judge})` read-only 2–3 candidates + evidence-rubric judge (majority-only verdict rejected), `evaluateSwarmActivation(route)` (≥3 independent read-only lanes), `smartJudge({findings, rubric})` → `{selected, rejected, uncertainty, requiredValidation}` — cannot waive security/completion. All behind `experiments.deliberation.enabled` (default false); zero calls/prompt content when disabled.
- FR-022: `src/core/experiments/dynamicWorkflow.js` — `composeWorkflow({blocks, constraints})` from a frozen known-block catalog only; `validateComposition(graph)` rejects cycles/unknown blocks/budget-permission-ownership violations; `runProgram({tasks})` dependency graph with per-task route/completion, finite breakers (`maxAttemptsPerFailure`, global no-progress cap, genuine-blocker classification); fault injection hooks; NO auto-promotion, NO new state DB (program state reuses the C10 record *shape* — derived from the CONTRACTS.md C10 contract text, NOT imported from the TASK-006 module, since they are same-wave).
- FR-023: net-gain verdict — each experiment emits a scorecard record `{experimentId, taskClass, baselineRef, deltas:{quality,rework,latency,calls}, verdict:'net-gain'|'neutral'|'negative'}`; promotion requires `net-gain` + maintainer review; `neutral|negative` → stays disabled or is removed.

## 6. Fullstack scope

### Backend
- New: `src/decision/{protocol,statePacket,client,registry,preflight,lease,shadow}.js`, `src/core/memory/{learningCandidates,deltaOverlays}.js`, `src/core/experiments/{deliberation,dynamicWorkflow}.js`, `scripts/audit/decision-coverage.mjs`, `template_project/.claude/ukit/{index/unic-decision.mjs, runtime/resumable-run.mjs}` (+ `.claude/ukit/` synced copies).
- Modified: `src/core/runtimeConfig.js` (config blocks + validators), `template_project/ukit/storage/config.json` (shipped defaults), `src/index/taskRouting.js` (shadow wiring), `template_project/.claude/ukit/index/route-task.mjs` (+ installed copy), `template_project/.claude/ukit/runtime/{execution-ledger.mjs,reinject-context.mjs}` (+ installed copies), `src/core/memory/store.js` (candidate listing bridge), `manifests/engineConformance.yaml`, `docs/ENGINE_CONFORMANCE.md`, `tests/consistency/engineConformance.test.js`.

### Database / schema / migrations
- `.ukit/storage/runs/<taskId>.json` (new, additive); `decisions.tsv` gains decision-receipt rows (append-only, existing writer); memoryV2 `records.json` gains `learning-candidate` provenance records (additive; `schemaVersion` unchanged — new `provenance` value + `meta` fields only). No destructive migration; older readers ignore new fields.

### API contract
- Outbound: `POST <unicBaseUrl>/v1/chat/completions` `{model, messages:[{role:'user',content:statePacket}], tools:[questionSchema…]}` → `choices[0].message.tool_calls[]`, `finish_reason:'tool_calls'`. No-tools request = health probe only.
- Internal module APIs: exact signatures in §5 FRs.

### Frontend UI and state
- N/A — CLI/hook product; user-facing surface is route stdout text (unchanged at stage=off) and `decisions.tsv` rows.

### Integration
- route-task finalize → shadow/preflight (stage-gated, deadline-bounded); ledger journal → resumable-run events; reinject-context → resume record; memoryV2 → learning candidates; conformance manifest ↔ doc ↔ test triangle.

### Security and permissions
- Sensitive-value scan before state serialization and before transport (fail-closed → `blocked-sensitive`); credentials via `resolveGatewayApiKey` env indirection only; receipts/telemetry carry codes/bands/fingerprints — never state text, headers, prompts, source, secrets; returned `tool_calls` are data, never dispatched.

### Performance
- Hook deadline discipline: adapter honors caller `deadlineMs`; R0/R1 ≤1 decision batch at the initial boundary, no retry batch; state ≤1024/512 tokens; zero cost at stage=off (early return before any work).

### Observability / logging
- `decisions.tsv` rows for shadow/applied/fallback receipts; circuit-breaker state transitions logged once per transition; missing usage = `unknown`, never zero.

### Deployment and rollback
- All stages default `off`; per-family rollback independent; global `decisionPlane.enabled=false`; rollback = config flip, no state migration; resumable-run records additive-ignorable; overlays removable restoring base.

## 7. Data model

C10 CompactResumableRun, C11 LearningCandidate + DeltaOverlay, C13 DecisionQuestion/Batch, C14 DecisionAnswer/BatchResult, C15 DecisionPreflight/Lease, C16 DecisionApplicationReceipt/CacheEpoch, C17 DecisionCatalogEntry — shapes exactly as `docs/pstack/CONTRACTS.md` §C10–C17 (quoted in §5 above where normative). Bounds: hypotheses ≤8, decisions ≤12, evidenceRefs ≤24, escalationHistory ≤8, enum labels ≤11, leaseChoices [1,2,5,10], journal/record caps reuse ledger conventions.

## 8. API contract

Covered in §6 API contract + §5 signatures. Error codes (typed outcomes): `accepted | abstained | invalid | unavailable | timeout | blocked-sensitive | unsupported`; resume status: `fresh | stale | invalid | absent`; overlay status: `proposed | approved | rejected | expired | conflict`.

## 9. UI behavior

N/A — no UI. Route stdout unchanged at stage=off; shadow adds no stdout lines (receipts go to `decisions.tsv` only).

## 10. Edge cases

- Endpoint outage/timeout mid-shadow → fallback + one bounded diagnostic; circuit open → immediate fallback.
- Malformed/duplicate/reordered `tool_calls` → per-question invalidation, batch `partial`.
- Vietnamese/mixed state → never the English checkpoint; unclassifiable → `auto`.
- Oversize state → `state-too-large` + fallback, never silent truncation.
- Corrupt resumable record → `invalid` + warning, never crash; lock contention → journal, not unlocked write.
- Source/index change between persist and resume → selective invalidation, completed receipts kept only if freshness holds.
- One-off instruction → never becomes a candidate (recurrence + cross-session required); conflicting user/project preferences → conditional refinement, project wins.
- Experiment disabled → zero calls, zero prompt content (asserted by test).
- No-progress loop in dynamic workflow → finite breaker → genuine blocker, never infinite.

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| protocol encode/parse | happy batch; malformed args; duplicate/reordered/unknown names; non-finite; no-tools probe | `tests/decision/protocol.test.js` |
| state packet | budget 1024/512 boundary; redaction blocks secrets; `state-too-large` | `tests/decision/statePacket.test.js` |
| client | typed outcomes; timeout; circuit open; auth header per key source; checkpoint routing EN/VI/unknown | `tests/decision/client.test.js` |
| registry/preflight/lease | catalog validation; atomic bundle; cross-field rejection; lease invalidation codes; cache-epoch modes | `tests/decision/registry.test.js`, `tests/decision/preflight.test.js`, `tests/decision/lease.test.js` |
| shadow + coverage | shadow receipt redaction; fallback on outage; allowlist audit pass/fail | `tests/decision/shadow.test.js`, `tests/scripts/decisionCoverage.test.js` |
| mirror CLI | fixture replay parity; health-probe shape; no dispatch | `tests/index/unicDecision.test.js` |
| resumable run | schema bounds; persist/resume fresh; stale on source change; corrupt record; journal-on-lock-timeout | `tests/core/resumableRun.test.js`, `tests/hooks/resumableRunWiring.test.js` |
| learning | recurrence threshold; scope-leak matrix; conflict refinement; unapproved never applied | `tests/core/learningCandidates.test.js` |
| overlays | delta apply; base-version conflict; rollback restores base; no full-copy | `tests/core/deltaOverlays.test.js` |
| conformance | new rows valid; promotionEvidence shape; doc↔manifest parity | `tests/consistency/engineConformance.test.js` |
| experiments | disabled→zero calls; arena/swarm activation predicates; judge can't waive floors; composition validation; no-progress breaker | `tests/core/experimentsDeliberation.test.js`, `tests/core/experimentsDynamicWorkflow.test.js` |
| config | new blocks defaults/validation; stage keys absent→off | `tests/core/runtimeConfig.test.js` (+parity) |

## 12. Acceptance criteria

- [ ] `yarn test` green including all new suites; `yarn test:release-core` green.
- [ ] `decisionPlane.stage=off` → zero outbound calls, byte-identical route output (fixture).
- [ ] Fake-transport shadow run produces a redacted `decisions.tsv` receipt; outage → deterministic fallback.
- [ ] `node scripts/audit/decision-coverage.mjs` exits 0 on committed allowlist; fails on a seeded unregistered decision.
- [ ] Resumable record round-trips: interrupt → resume correct phase/nextAction; source change → `stale` + selective invalidation.
- [ ] Unapproved learning candidate never affects policy; approved overlay applies as delta; rollback restores base.
- [ ] Conformance manifest/doc/test agree on new rows incl. promotionEvidence.
- [ ] Experiments disabled → zero calls/content; enabled fixture → bounded fan-out, judge cannot waive floors, no-progress breaker terminates.
- [ ] No literal credentials anywhere (`git grep` clean); multi-engine: no engine-specific branch on provider identity.

## 13. Migration / upgrade steps

- Existing installs: all new config keys additive with `off`/disabled defaults — no migration needed; `.ukit/storage/runs/` created lazily; memoryV2 records additive; older readers ignore new fields/receipts (C10/C11/C13–C17 versioning rules).

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| M07 stage this cycle | machinery + shadow-capable, all stages `off` | "implemented for real" = real client/wiring/fallback; promotion needs live evidence |
| OpenAI endpoint base URL | reuse `resolveGatewayBaseUrl` (ANTHROPIC_BASE_URL chain) + `/v1/chat/completions` | same UNIC gateway; `unic-gateway.mjs` deliberately ignores `OPENAI_BASE_URL` |
| Auth | `resolveGatewayApiKey` source→header map (Bearer / x-api-key) | existing proven pattern; no new credential surface |
| Receipt sink | `decisions.tsv` via ledger `appendDecision` (mirror side); src returns receipt objects | one append-only log; src/decision stays I/O-light |
| Resumable state owner | new template-native `runtime/resumable-run.mjs` + ledger journal event | ledger is mirror-native; avoids src↔mirror parity burden |
| M04.1 stage key | `continuity.resumableRun.stage` | not a `routing.*` concern; named-keys table extended |
| Learning storage | memoryV2 records (`provenance:'learning-candidate'`) + overlays in records `meta` | existing store/promotion flow; no second DB |
| M06 wiring | modules + fixtures only; NOT wired into route-task | experiments must be isolated; activation evaluated by fixtures |
| Coverage guard | allowlisted audit (M07.2 posture), not enforcing | spec: enforcing only at M07.4 |
| Live probe | opt-in `UKIT_DECISION_LIVE_PROBE=1`, skipped in CI | offline CI mandatory |

## 15. Review checklist

- [x] Every FR testable (Given/When/Then or command).
- [x] All layers covered or N/A'd with reason (UI = N/A).
- [x] No vague instructions; exact paths/signatures/keys given.
- [x] Dependencies explicit (§5/§6 + task files).
- [x] Phase 0 sweep: INDEX empty (C51 archived), no stale tasks, `docs/TASKS.md` absent, git clean except RUN.md cursor — nothing to fold in.
