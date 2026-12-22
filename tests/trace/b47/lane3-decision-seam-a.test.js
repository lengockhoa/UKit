// b47 lane3 — rows 1-10 (V5-03 decision seam: runtimeDecide, preflight, shadow, gateway, dispatch guard).
// Drives the real production entry points in temp dirs/HOMEs; each row asserts measured production behavior.
import { it, after } from '../nodeTestCompat.mjs';
import {
  SENTENCES, rowTitle, must, teardownLane3Drives, writeRowArtifact, fsArtifactCheck,
  decideDrive, preflightDrive, gatewayDrive, guardDrive, clsMod,
} from './helpers-lane3.js';

after(() => { teardownLane3Drives(); });

// V5-03:002 — intake→verification→recovery through the actual owner-controlled runtime
it(rowTitle('V5-03:002', SENTENCES['V5-03:002'], 'driven: preflight build→validate→apply arc over the real decision batch, lease epoch and fallback preflight'), { timeout: 300_000 }, async () => {
  const pf = await preflightDrive();
  const v = pf.v;
  must(v.batch.version === 1 && v.batch.boundary === 'preflight', `preflight batch boundary ${JSON.stringify(v.batch)}`);
  must(v.batch.idShape && v.batch.taskBoundary === 'task', `preflight batch id/taskBoundary ${JSON.stringify(v.batch)}`);
  must(JSON.stringify(v.batch.askedKeys) === JSON.stringify(v.batch.atomic[0]), 'atomicQuestionGroups must equal the asked keys');
  must(v.validated.status === 'validated' && v.validated.bundle.status === 'validated', `validate status ${v.validated?.status}`);
  must(v.validated.bundle.rigor === 'R3' && v.validated.bundle.verificationDepth === 'impact', `validated bundle floors ${JSON.stringify(v.validated.bundle)}`);
  must(v.validated.bundle.leaseUnit === 'generation' && v.validated.bundle.leaseGranted === 2, `validated lease ${JSON.stringify(v.validated.bundle)}`);
  must(v.apply.receiptStatus === 'applied' && v.apply.confirmation === 'native-context-captured' && v.apply.fingerprint === 'cfp-1', `apply receipt ${JSON.stringify(v.apply)}`);
  must(v.applyAdvisoryConfirmation === 'adapter-applied', `advisory confirmation ${v.applyAdvisoryConfirmation}`);
  must(v.applyNoHost.receiptStatus === 'rejected' && v.applyNoHost.preflightStatusStillValidated, 'no host must reject the receipt and leave the bundle validated (never half-applied)');
  must(v.fallback.status === 'fallback' && v.fallback.fallbackRigorMatchesRoute === true && v.fallback.depth === 'impact', `fallback bundle ${JSON.stringify(v.fallback)}`);
  must(v.fallback.leaseGranted === 1 && v.fallback.batchId === null, `fallback lease/batchId ${JSON.stringify(v.fallback)}`);
  must(v.fallbackConfirmation === 'fallback-applied', `fallback confirmation ${v.fallbackConfirmation}`);
  must(v.epoch.initialChangeMode === 'pre-lane' && v.epoch.initialStatus === 'open', `cache epoch init ${JSON.stringify(v.epoch)}`);
  must(v.epoch.nullChangeMode === 'pre-lane' && v.epoch.nullRequiresPreflight === true, 'pre-lane change must require preflight');
  must(v.epoch.sensitiveChangeMode === 'new-epoch' && v.epoch.sensitiveRequiresPreflight === true, `sensitive change ${JSON.stringify(v.epoch)}`);
  must(v.epoch.childEpochId === 'e-1:next' && v.epoch.childParentId === 'e-1' && v.epoch.closedStatus === 'closed', `epoch rotation ${JSON.stringify(v.epoch)}`);
  const file = writeRowArtifact('V5-03:002', { surface: 'src/decision/preflight.js', drive: 'buildPreflightBatch→validatePreflightAnswers→applyPreflight→buildFallbackPreflight→applyEpochChange', measured: v });
  must(fsArtifactCheck(file), 'artifact must exist on disk');
});

// V5-03:042 — decisions traced to actual production owners
it(rowTitle('V5-03:042', SENTENCES['V5-03:042'], 'driven: registry entry owners, preflight question owner, gateway authority sources and the CLI↔gateway file ownership chain'), { timeout: 300_000 }, async () => {
  const dec = await decideDrive();
  must(dec.v.entriesOk === true, `runtime decision owners ${JSON.stringify(dec.v.entries)}`);
  must(dec.v.entries.every((e) => e.owner === 'runtimeDecide' || e.owner === 'vmEngine'), `owners must be runtimeDecide/vmEngine, got ${JSON.stringify(dec.v.entries.map((e) => e.owner))}`);
  const pf = await preflightDrive();
  must(pf.v.questions.everyOwnerTaskRouting === true, 'preflight questions must be owned by taskRouting');
  must(pf.v.questions.everyFamilyPreflight === true, 'preflight questions must carry the preflight family');
  const gw = await gatewayDrive();
  must(gw.v.defaultUrl.source === 'default' && gw.v.configJsonSource.source === 'ukit-config-json' && gw.v.gatewayFileSource.source === 'gatewayDecision-json' && gw.v.envSource.source === 'env', `authority source labels ${JSON.stringify(gw.v)}`);
  must(gw.v.cliWritesFileProbeReads === true, 'decision CLI must own the same gatewayDecision.json the probe reads');
  must(gw.v.status.overrideUnderHome === true, `--status overrideFile must live under the given home (${gw.v.status.overrideUnderHome})`);
});

// V5-03:049 — real schema and entry points where semantics suffice
it(rowTitle('V5-03:049', SENTENCES['V5-03:049'], 'driven: real preflight question schema, runtime decision entries and cross-surface gatewayDecision.json reuse instead of reimplemented shapes'), { timeout: 300_000 }, async () => {
  const pf = await preflightDrive();
  const q = pf.v.questions;
  must(q.everySchemaVersion1 === true, 'every preflight question must carry schemaVersion 1');
  must(JSON.stringify(q.laneCandidates) === JSON.stringify(['dispatch-worker', 'handoff']), `lane candidates from hostCapabilities ${JSON.stringify(q.laneCandidates)}`);
  must(JSON.stringify(q.roleCandidates) === JSON.stringify(['unic-code', 'unic-lite']), `model role candidates ${JSON.stringify(q.roleCandidates)}`);
  must(JSON.stringify(q.leaseCandidates) === JSON.stringify(q.leaseChoicesSource.map(String)), `lease candidates must come from DEFAULT_LEASE_CHOICES ${JSON.stringify(q.leaseCandidates)}`);
  must(q.capabilityCandidates.includes('required-only') && q.capabilityCandidates.includes('required+recommended'), `capability candidates ${JSON.stringify(q.capabilityCandidates)}`);
  must(q.effortCandidates.every((e) => ['low', 'medium', 'high'].includes(e)), `effort candidates ${JSON.stringify(q.effortCandidates)}`);
  const dec = await decideDrive();
  must(dec.v.batchShape.questionSchemaVersion === 1 && typeof dec.v.batchShape.questionInstruction === 'string' && dec.v.batchShape.questionInstruction.length > 0, `runtime question schema ${JSON.stringify(dec.v.batchShape)}`);
  must(JSON.stringify(dec.v.batchShape.questionCandidates) === JSON.stringify(dec.v.batchShape.registeredCandidates), 'runtime question candidates must come from the registered decision entry');
  must(dec.v.batchShape.statePacketKeys.join(',') === 'decisionKey,eventType,nodeId,planInstanceId,reason,stateVersion', `state packet keys ${JSON.stringify(dec.v.batchShape.statePacketKeys)}`);
  const gw = await gatewayDrive();
  must(gw.v.keyOnly.baseUrlKept === true && gw.v.keyOnly.keyChanged === true, `--key must patch only the key field of the real gateway file (${JSON.stringify(gw.v.keyOnly)})`);
});

// V5-03:051 — reassess when the change expands callers, behavior or owner authority
it(rowTitle('V5-03:051', SENTENCES['V5-03:051'], 'driven: frozen registry bounds, wholesale malformed-item fallback, unregistered-key and throwing-gateway containment in the real decider'), { timeout: 300_000 }, async () => {
  const dec = await decideDrive();
  const v = dec.v;
  must(v.frozen.registry === true && v.frozen.runtime === true, `registries must stay frozen (${JSON.stringify(v.frozen)})`);
  must(v.frozen.lengthsStable === true, 'composition must never mutate DECISION_REGISTRY or RUNTIME_DECISIONS');
  must(v.nonObject.length === 4 && v.nonObject.every(Boolean), 'every non-object item must fall back invalid/escalate');
  must(v.unregistered.decidedBy === 'fallback' && v.unregistered.code === 'invalid' && v.unregistered.contacts === 0, `unregistered key ${JSON.stringify(v.unregistered)}`);
  must(v.throwingClient.decidedBy === 'fallback' && v.throwingClient.code === 'invalid', `throwing client ${JSON.stringify(v.throwingClient)}`);
  must(v.invalidAnswer === true && v.missingValidAnswer === true, 'missing/invalid answers must fall back closed');
  must(v.vmBounds.tooMany === true && v.vmBounds.tooLong === true && v.vmBounds.unregistered === true, `vm classify widening bounds ${JSON.stringify(v.vmBounds)}`);
  must(v.vmBoundsContacts === 0, 'malformed/unregistered vm questions must never reach the gateway');
  const guard = await guardDrive();
  must(guard.v.forbidden.valid === false && guard.v.forbidden.violations.length === 2, `forbidden fields rejected (${JSON.stringify(guard.v.forbidden)})`);
  must(guard.v.bounded.maxRetries === 2 && guard.v.bounded.thirdExhausted === true, `guard must exhaust at 2 retries (${JSON.stringify(guard.v.bounded)})`);
  must(JSON.stringify(guard.v.bounded.removeFields) === JSON.stringify(['task.sourceSession']), `removeFields must stay bounded to the violating field (${JSON.stringify(guard.v.bounded.removeFields)})`);
  must(JSON.stringify(guard.v.bounded.violationPaths) === JSON.stringify(['task.sourceSession']), `violation paths (${JSON.stringify(guard.v.bounded.violationPaths)})`);
  must(guard.v.bounded.stopGuidance === true, 'exhausted guard must tell the caller to STOP retrying');
});

// V5-03:052 — smallest change fulfilling the acceptance contract
it(rowTitle('V5-03:052', SENTENCES['V5-03:052'], 'driven: minimal state packet, exactly-required fallback capabilities, smallest CLI diff and single-field guard removal'), { timeout: 300_000 }, async () => {
  const dec = await decideDrive();
  must(dec.v.batchShape.statePacketKeys.length === 6, `state packet must carry exactly 6 keys (${dec.v.batchShape.statePacketKeys.length})`);
  const pf = await preflightDrive();
  must(JSON.stringify(pf.v.fallback.capabilities) === JSON.stringify(['read']), `fallback capabilities must be exactly the required set (${JSON.stringify(pf.v.fallback.capabilities)})`);
  must(pf.v.fallback.leaseGranted === 1, `fallback lease must be the smallest owner-bounded choice (${pf.v.fallback.leaseGranted})`);
  must(pf.v.validated.bundle.activeCapabilities.join(',') === 'read', `validated capabilities smallest set (${JSON.stringify(pf.v.validated.bundle.activeCapabilities)})`);
  const gw = await gatewayDrive();
  must(gw.v.keyOnly.baseUrlKept && gw.v.keyOnly.keyChanged, '--key must be the smallest diff to the gateway file');
  const guard = await guardDrive();
  must(guard.v.valid.valid === true && guard.v.valid.violations.length === 0, 'clean task args must pass the validator untouched');
  must(guard.v.allow.action === 'allow' && guard.v.allow.argsSameRef === true && guard.v.allow.stateUnchanged === true, `clean args must be allowed with args passed through unchanged (${JSON.stringify(guard.v.allow)})`);
  must(guard.v.unscoped.action === 'block' && guard.v.unscoped.reason === 'unscoped' && guard.v.unscoped.notRecorded === true, `unscoped dispatch must be blocked and unrecorded (${JSON.stringify(guard.v.unscoped)})`);
});

// V5-03:080 — authority precedence over the real schema
it(rowTitle('V5-03:080', SENTENCES['V5-03:080'], 'driven: real authority chain env > gatewayDecision.json > config.json > default with ANTHROPIC_* never consulted and key schemes honored'), { timeout: 300_000 }, async () => {
  const gw = await gatewayDrive();
  const v = gw.v;
  must(v.defaultUrl.baseUrl === 'https://openai.unicjsc.com' && v.defaultUrl.source === 'default', `default authority ${JSON.stringify(v.defaultUrl)}`);
  must(v.anthropicIgnored === true, 'ANTHROPIC_BASE_URL must never be consulted by the decision plane');
  must(v.envSource.source === 'env' && v.gatewayFileSource.source === 'gatewayDecision-json' && v.configJsonSource.source === 'ukit-config-json', `precedence labels ${JSON.stringify(v)}`);
  must(v.apiKeyEnv.value === 'env-key-1' && v.apiKeyEnv.scheme === 'auth-token' && v.apiKeyEnv.source === 'env', `env api key ${JSON.stringify(v.apiKeyEnv)}`);
  must(v.apiKeyScheme === 'api-key', `UKIT_DECISION_SCHEME override ${v.apiKeyScheme}`);
  must(v.apiKeyFile.value === 'gj-key-1234567890' && v.apiKeyFile.source === 'gatewayDecision-json', `file api key ${JSON.stringify(v.apiKeyFile)}`);
  must(v.apiKeyNone.value === null && v.apiKeyNone.source === null, `unconfigured key ${JSON.stringify(v.apiKeyNone)}`);
  must(v.lock.hadFirst && v.lock.secondBlocked && v.lock.reacquiredAfterRelease, `gateway write lock exclusivity (${JSON.stringify(v.lock)})`);
  must(v.barriers.changedExit === 1 && v.barriers.lockedExit === 1 && v.barriers.changedMsg && v.barriers.lockedMsg && v.barriers.concurrentWriterPreserved, `concurrent-write barriers must refuse to write (${JSON.stringify(v.barriers)})`);
  const dec = await decideDrive();
  must(dec.v.statusMap.stallTimeout === 'continue_observe' && dec.v.statusMap.retryTimeout === 'no_retry' && dec.v.statusMap.routeTimeout === 'escalate', `conservative per-owner fallback actions ${JSON.stringify(dec.v.statusMap)}`);
});

// V5-03:110 — deterministic vs inferred routing over real entry points
it(rowTitle('V5-03:110', SENTENCES['V5-03:110'], 'driven: real contact accounting — passthrough 0, registered model_decision 1, unregistered 0, shadow-off 0 — with the genuine chat-completions parse path'), { timeout: 300_000 }, async () => {
  const dec = await decideDrive();
  must(dec.v.passthroughIdentity === true, 'deterministic local signals must pass through by identity');
  must(dec.v.passthroughContacts === 0, 'deterministic routing must make zero gateway contacts');
  must(dec.v.contacts === 1, `inferred routing must make exactly one gateway contact (${dec.v.contacts})`);
  must(dec.v.model.decidedBy === 'model' && dec.v.model.decisionKey === 'runtime.node_route.v1' && dec.v.model.action === 'completed', `model outcome ${JSON.stringify(dec.v.model)}`);
  must(dec.v.unregistered.contacts === 0, 'unregistered keys must never reach the gateway');
  must(dec.v.vmRouted.action === 'route' && dec.v.vmRouted.outcome === 'completed' && dec.v.vmRouted.decisionKey === 'runtime.node_route.v1', `vm routed outcome ${JSON.stringify(dec.v.vmRouted)}`);
  must(dec.v.vmEscalate.action === 'escalate' && dec.v.vmEscalate.decisionKey === 'runtime.node_route.v1', `vm escalate passthrough ${JSON.stringify(dec.v.vmEscalate)}`);
  must(dec.v.vmFallback.action === 'escalate' && dec.v.vmFallback.fallbackCode === 'invalid', `vm fallback ${JSON.stringify(dec.v.vmFallback)}`);
  must(dec.v.vmAdapterError.action === 'escalate' && dec.v.vmAdapterError.fallbackCode === 'adapter-error', `vm adapter error ${JSON.stringify(dec.v.vmAdapterError)}`);
  must(dec.v.vmKeys.frozen === true && dec.v.vmKeys.joined === 'runtime.node_route.v1,runtime.node_classify.v1', `VM_NODE_DECISION_KEYS ${JSON.stringify(dec.v.vmKeys)}`);
  const pf = await preflightDrive();
  must(pf.v.shadowOff.null === true && pf.v.shadowOff.contacts === 0, 'shadow stage off must cost nothing and never touch the transport');
  must(pf.v.shadow.contacts === 1 && pf.v.shadow.urlHit === true, `shadow must hit the real decision endpoint (${JSON.stringify(pf.v.shadow)})`);
  must(pf.v.shadow.outcomeClass === 'accepted' && pf.v.shadow.fallbackCode === null && pf.v.shadow.preflightNull === true, `shadow receipt ${JSON.stringify(pf.v.shadow)}`);
  must(JSON.stringify(pf.v.shadow.decisionKeys) === JSON.stringify(pf.v.shadow.productionKeys), `shadow decision keys must be PREFLIGHT_DECISION_KEYS (${JSON.stringify(pf.v.shadow.decisionKeys)})`);
  must(pf.v.shadow.bandsKeys.length === 7 && pf.v.shadow.bandHigh === 'very-high', `probability bands ${JSON.stringify(pf.v.shadow.bandsKeys)}`);
  must(pf.v.shadowPartial.allKeysBanded === true && pf.v.shadowPartial.allUnknown === true && pf.v.shadowPartial.outcomeClass === 'partial', `partial shadow bands ${JSON.stringify(pf.v.shadowPartial)}`);
  must(pf.v.canary.stage === 'canary' && pf.v.canary.preflightStatus === 'validated', `canary validated stays preflight-validated (${JSON.stringify(pf.v.canary)})`);
  must(pf.v.canaryBlocked.preflightStatus === 'fallback' && pf.v.canaryBlocked.leaseGranted === 1, `canary blocked falls back to baseline (${JSON.stringify(pf.v.canaryBlocked)})`);
  must(pf.v.canaryDown.outcomeClass === 'unavailable' && pf.v.canaryDown.preflightStatus === 'fallback', `canary down falls back (${JSON.stringify(pf.v.canaryDown)})`);
  must(pf.v.shadow.redacted === true, 'shadow receipt must never leak route risk signals');
  const file = writeRowArtifact('V5-03:110', { surface: 'src/decision/runtimeDecide.js + src/decision/shadow.js', drive: 'contact accounting + shadow evaluator stages off/shadow/canary', measured: { contacts: { passthrough: dec.v.passthroughContacts, model: dec.v.contacts, unregistered: dec.v.unregistered.contacts, vmBounds: dec.v.vmBoundsContacts, shadowOff: pf.v.shadowOff.contacts, shadow: pf.v.shadow.contacts }, bands: pf.v.shadow.bandsKeys, stages: { off: pf.v.shadowOff.null, shadow: pf.v.shadow.outcomeClass, canaryValidated: pf.v.canary.preflightStatus, canaryBlocked: pf.v.canaryBlocked.preflightStatus, canaryDown: pf.v.canaryDown.preflightStatus } } });
  must(fsArtifactCheck(file), 'artifact must exist on disk');
});

// V5-03:112 — reassess deterministic/inferred routing when it expands affected callers, behavior or owner authority
it(rowTitle('V5-03:112', SENTENCES['V5-03:112'], 'driven: real widening bounds — vm question 8 candidates / 240-char instruction, per-key confidence floors, guard fingerprint chains — with measured artifacts'), { timeout: 300_000 }, async () => {
  const dec = await decideDrive();
  must(dec.v.vmBounds.maxCandidates === 8 && dec.v.vmBounds.tooMany === true, 'a 9th candidate must escalate as malformed-question');
  must(dec.v.vmBounds.maxInstructionLength === 240 && dec.v.vmBounds.tooLong === true, 'a 241-char instruction must escalate as malformed-question');
  must(dec.v.confidence.low === true, 'confidence 0.3 below the 0.6 default floor must fall back low_confidence');
  must(dec.v.confidence.perKeyOverride === true, 'the per-key floor override must admit 0.3 for its own key only');
  must(dec.v.confidence.nullPasses === true, 'null confidence must not be floor-checked');
  must(dec.v.entriesOk === true, `owner authority stays with runtimeDecide/vmEngine entries (${JSON.stringify(dec.v.entries)})`);
  const guard = await guardDrive();
  must(guard.v.bounded.rewordedCounts === true, 'reworded prose must not reset the guard chain');
  must(guard.v.bounded.firstAttempts === 1 && guard.v.bounded.secondAttempts === 2 && guard.v.bounded.thirdAttempts === 3, `attempts accumulate per fingerprint (${JSON.stringify(guard.v.bounded)})`);
  must(guard.v.independentChains.action === 'block' && guard.v.independentChains.attempts === 1, 'an exhausted chain binds to the task fingerprint — a different taskInstanceId is blocked on its first attempt');
  must(guard.v.independentSessions.action === 'block' && guard.v.independentSessions.attempts === 1, 'a different session cannot reset the exhausted chain either');
  must(guard.v.exempt.action === 'allow', 'the seance session must stay exempt');
  const pf = await preflightDrive();
  must(pf.v.determinism.sameInputsSameBatchId === true && pf.v.determinism.changedIntentNewBatchId === true, `batch ids must fingerprint their state (${JSON.stringify(pf.v.determinism)})`);
  const file = writeRowArtifact('V5-03:112', { surface: 'src/decision/runtimeDecide.js + .claude/ukit/runtime/omp-task-dispatch-guard.mjs', drive: 'widening bounds vm-question 8/240 + per-key confidence floor + guard chains', measured: { vmBounds: dec.v.vmBounds, confidence: dec.v.confidence, guard: { maxRetries: guard.v.bounded.maxRetries, attempts: [guard.v.bounded.firstAttempts, guard.v.bounded.secondAttempts, guard.v.bounded.thirdAttempts], removeFields: guard.v.bounded.removeFields }, determinism: pf.v.determinism } });
  must(fsArtifactCheck(file), 'artifact must exist on disk');
});

// V5-03:113 — smallest scope for deterministic/inferred routing
it(rowTitle('V5-03:113', SENTENCES['V5-03:113'], 'driven: smallest real routing surfaces — 6-key state packet, required-only fallback set, single-field guard removal, --key-only file diff'), { timeout: 300_000 }, async () => {
  const dec = await decideDrive();
  must(dec.v.batchShape.statePacketKeys.length === 6, `state packet must stay minimal (${JSON.stringify(dec.v.batchShape.statePacketKeys)})`);
  must(dec.v.passthroughContacts === 0 && dec.v.contacts === 1, 'routing must add no avoidable gateway contacts');
  const pf = await preflightDrive();
  must(JSON.stringify(pf.v.fallback.capabilities) === JSON.stringify(['read']), `fallback scope smallest (${JSON.stringify(pf.v.fallback.capabilities)})`);
  must(pf.v.fallback.leaseGranted === 1, `fallback lease smallest (${pf.v.fallback.leaseGranted})`);
  const gw = await gatewayDrive();
  must(gw.v.keyOnly.keyChanged && gw.v.keyOnly.baseUrlKept, 'CLI must write only the changed field');
  const guard = await guardDrive();
  must(JSON.stringify(guard.v.bounded.removeFields) === JSON.stringify(['task.sourceSession']), `guard removal must touch only the violating field (${JSON.stringify(guard.v.bounded.removeFields)})`);
  must(guard.v.allow.action === 'allow', 'clean dispatch must stay untouched');
});

// V5-03:121 — [Implement Intake and Playbook] classification + applicable guidance
it(rowTitle('V5-03:121', SENTENCES['V5-03:121'], 'driven: real classifier kinds/extraction/restrictions plus preflight guidance candidates from the host capability map'), { timeout: 300_000 }, async () => {
  const pf = await preflightDrive();
  const q = pf.v.questions;
  must(q.everyOwnerTaskRouting === true && q.everyFamilyPreflight === true && q.everySchemaVersion1 === true, `guidance question shape ${JSON.stringify({ owner: q.everyOwnerTaskRouting, family: q.everyFamilyPreflight, schema: q.everySchemaVersion1 })}`);
  must(pf.v.floors.rigorFloorR3 === true, `rigor floor must be r3 with r2 excluded (${JSON.stringify(pf.v.floors)})`);
  must(pf.v.floors.depthNoTargeted === true, 'high-risk depth floor must exclude targeted and include impact');
  must(q.rigorCandidates[0] === 'r3' && !q.rigorCandidates.includes('r2'), `rigor candidates floored at build time (${JSON.stringify(q.rigorCandidates)})`);
  must(q.depthCandidates.includes('impact') && !q.depthCandidates.includes('targeted'), `depth candidates floored (${JSON.stringify(q.depthCandidates)})`);
  must(q.capabilityCandidates.includes('required-only') && q.capabilityCandidates.includes('required+recommended') && q.capabilityCandidates.length === 2, `capability guidance candidates (${JSON.stringify(q.capabilityCandidates)})`);
  must(q.leaseCandidates.join(',') === '1,2,5,10', `lease guidance from DEFAULT_LEASE_CHOICES (${JSON.stringify(q.leaseCandidates)})`);
  must(JSON.stringify(pf.v.batch.askedKeys) === JSON.stringify(pf.v.batch.atomic[0]), 'guidance must be asked atomically over exactly the asked keys');
  // the same production classifier that feeds intake drives the guidance lanes directly here
  const kindDefect = clsMod.classifyKind('Fix the crash on startup');
  const kindQuestion = clsMod.classifyKind('What is the current status?');
  const ex = clsMod.extractRequirements('Add feature X in src/x.js. Do not touch .env files.');
  must(kindDefect === 'defect' && kindQuestion === 'question', `classifyKind ${kindDefect}/${kindQuestion}`);
  must(ex.files.includes('src/x.js'), `extracted files ${JSON.stringify(ex.files)}`);
  must(ex.prohibitions.length >= 1, `extracted prohibitions ${JSON.stringify(ex.prohibitions)}`);
  must(clsMod.isRestrictionReq('prohibition', 'never commit secrets to the repo') === true, 'prohibition sentences are restriction requirements');
  must(clsMod.isRestrictionReq('feature', 'add the parser') === false, 'feature sentences are live work, not restrictions');
  const rel = clsMod.classifyPrompt({ text: 'Fix the crash on startup', requirements: [{ id: 'r0', text: 'Add feature X in src/x.js', status: 'active', kind: 'feature' }] });
  must(rel.relation?.type === 'defect' && rel.relation?.method === 'defect-cue', `classifyPrompt relation ${JSON.stringify(rel.relation)}`);
  must(clsMod.classifyPrompt({ text: 'x', origin: 'system' }).relation === null, 'system-origin prompts carry no relation');
  const gw = await gatewayDrive();
  must(gw.v.errors.schemeExit === 1 && gw.v.errors.valueExit === 1 && gw.v.errors.unknownExit === 1, `CLI argument classification exits 1 on bad input (${JSON.stringify(gw.v.errors)})`);
  must(gw.v.errors.schemeMsg && gw.v.errors.valueMsg && gw.v.errors.unknownMsg, `CLI argument error messages (${JSON.stringify(gw.v.errors)})`);
});
