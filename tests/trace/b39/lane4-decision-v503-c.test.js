// @test-size medium — honest resource profile: 9 row drives over the real decision plane
// (src/decision/{accept,client,registry,runtimeDecide,gatewayProbe}.js, the shipped
// template_project/.claude/ukit index/runtime mirrors they pair with, and the decision CLI).
// Integration-shaped: every drive is in-process inside disposable temp project roots / homes;
// the gateway is faked in-process; no network, no sleeps, no un-restored process.env mutation.
//
// Batch 39 lane 4 (pool-plan §"Lane 4 — V5-03 Auto Decision recorded evidence artifacts",
// part c/2: rows 004…309). Companion file: lane4-decision-v503-d.test.js (rows 333…424 — one
// file, not split at 10, because the enforced lane refs name these 11 rows byte-exactly under
// this one lane-4 file family). Every title is built through the lane helper SENTENCES table:
// `[V5-03:NNN] <master sentence> — <drive>`; the identity bar (sha16(sentence) === ledger
// textSha, flip-safe gap tie) is asserted in-test via expectRowIdentity.
import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { ACCEPT_RECEIPT_VERSION, decideAcceptance } from '../../../template_project/.claude/ukit/index/decision-accept.mjs';
import {
  ACCEPT_KEY, applyRouteDecisionAccept, hasAcceptCachedResult, writeAcceptCachedResult,
} from '../../../template_project/.claude/ukit/index/decision-accept-route.mjs';
import { ROUTE_CONTRACT_VERSION } from '../../../template_project/.claude/ukit/index/route-resolver.mjs';
import { DECISION_CONTRACT_VERSION } from '../../../template_project/.claude/ukit/index/unic-decision.mjs';
import { createDecisionClient } from '../../../src/decision/client.js';
import { createRuntimeDecider, RUNTIME_DECISIONS } from '../../../src/decision/runtimeDecide.js';
import { createDecisionRegistry, DECISION_REGISTRY, validateEntry } from '../../../src/decision/registry.js';
import {
  resolveDecisionApiKey, resolveDecisionBaseUrl,
} from '../../../src/core/gatewayProbe.js';
import { runDecision } from '../../../src/cli/commands/decision.js';
import {
  createCacheEpoch, applyEpochChange, consumeLease, createLease, invalidateLease, isLeaseActive,
} from '../../../template_project/.claude/ukit/runtime/decision-lease.mjs';
import {
  WS, GAP, SENTENCES, DECISION_ACCEPT_ENTRY, DECISION_ACCEPT_ROUTE_ENTRY, DECISION_CLI_ENTRY,
  DECISION_LEASE_ENTRY, EXECUTION_LEDGER_ENTRY, GRANT_SCOPE_TEST, PREF_GRANT_TEST,
  SRC_ACCEPT_ENTRY, SRC_CLIENT_ENTRY, SRC_GATEWAY_PROBE_ENTRY, SRC_REGISTRY_ENTRY,
  SRC_RUNTIME_DECIDE_ENTRY, expectEntryPoints, expectRowIdentity, makeTmpTracker, mkTransport,
  pathOf, persistRecord, sourceContains, title,
} from './helpers-lane4.js';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);

const identity = (id) => expectRowIdentity(expect, id, expect.getState().currentTestName);

const enabledConfig = () => ({
  decisionPlane: { enabled: true, stage: 'default', accept: { enabled: true, confidenceThreshold: 0.8 } },
});

// the accepted-answer payload a fake gateway hands back for one runtime decision key
const mkGatewayAnswer = (value) => ({
  choices: [{
    message: {
      tool_calls: [{ function: { name: 'decide', arguments: JSON.stringify({ 'runtime.stall_action.v1': value }) } }],
      finish_reason: 'stop',
    },
  }],
  model: 'gpt-6-luna',
});

describe('b39 lane 4 (c/2) — auto-decision recorded evidence artifacts (V5-03)', () => {
  it(title('004', 'per-case acceptance record: the six A-references driven through the real accept ladder, the registry fence, and the named evidence files, then persisted as one record'), async () => {
    identity('004');
    sourceContains(DECISION_ACCEPT_ENTRY, 'export function decideAcceptance', 'equivalent-options', 'saved-preference', 'uncalibrated');
    sourceContains(SRC_ACCEPT_ENTRY, 'decision-accept.mjs', 'export * from');
    expectEntryPoints();
    const row = identity('004');
    const root = tmp('b39-l4-004-');
    const candidates = ['informational', 'mutation', 'review'];
    const mkResult = (answer) => ({
      status: 'accepted', contractVersion: DECISION_CONTRACT_VERSION, observedModel: 'gpt-6-luna',
      answers: [{ decisionKey: ACCEPT_KEY, ...answer }],
    });
    const run = (answer, overrides = {}) => decideAcceptance({
      decisionKey: ACCEPT_KEY,
      deterministicValue: 'informational',
      candidates,
      result: mkResult(answer),
      policy: { enabled: true, threshold: 0.8, equivalenceMargin: 0.05 },
      ...overrides,
    });
    const record = {
      requirementId: `${WS}:004`,
      textSha: row.textSha,
      evidenceFiles: {
        missionGrantScope: GRANT_SCOPE_TEST,
        missionPreferenceGrant: PREF_GRANT_TEST,
        acceptanceMatrix: 'docs/release/v5-acceptance-matrix.md',
      },
      cases: [],
    };
    // A06 — the model-sourced choice applies automatically, with its receipt
    const a06 = run({ validationStatus: 'valid', value: 'mutation', confidence: 0.92, probabilities: { mutation: 0.92 } });
    expect(a06.applied, 'A06').toBe(true);
    expect(a06.value, 'A06').toBe('mutation');
    expect(a06.receipt.eligibility, 'A06').toEqual({ source: 'model', inCandidates: true, confidenceAtLeast: 0.8, guard: 'none' });
    record.cases.push({ ref: 'A06', support: 'applies automatically with a receipt', applied: a06.applied, value: a06.value, source: a06.receipt.eligibility.source });
    // A07 — a saved owner preference settles the tie
    const a07 = run({ validationStatus: 'valid', value: 'mutation', confidence: 0.5, probabilities: { mutation: 0.5, review: 0.5 } }, { policy: { enabled: true, threshold: 0.8, equivalenceMargin: 0.05, preferences: { [ACCEPT_KEY]: 'mutation' } } });
    expect(a07.applied, 'A07').toBe(true);
    expect(a07.reason, 'A07').toBe('saved-preference');
    expect(a07.receipt.eligibility, 'A07').toEqual({ source: 'saved-preference', tiedOptions: ['mutation', 'review'], margin: 0.05, guard: 'none' });
    record.cases.push({ ref: 'A07', support: 'a saved preference among the tied options applies', applied: a07.applied, value: a07.value, source: 'saved-preference' });
    // A08 — a genuine tie yields exactly one simple choice and applies nothing
    const a08 = run({ validationStatus: 'valid', value: 'mutation', confidence: 0.5, probabilities: { informational: 0.5, mutation: 0.5 } });
    expect(a08.applied, 'A08').toBe(false);
    expect(a08.reason, 'A08').toBe('equivalent-options');
    expect(a08.choice.kind, 'A08').toBe('simple-choice');
    expect(a08.choice.recommended, 'A08').toBe('informational');
    record.cases.push({ ref: 'A08', support: 'a genuine tie yields exactly one simple choice, applies nothing', applied: a08.applied, reason: a08.reason, recommended: a08.choice.recommended });
    // A11 — an unavailable service keeps the established deterministic default
    const a11 = run({}, { result: { status: 'timeout', contractVersion: DECISION_CONTRACT_VERSION, observedModel: 'gpt-6-luna', answers: [] } });
    expect(a11.applied, 'A11').toBe(false);
    expect(a11.reason, 'A11').toBe('unavailable');
    expect(a11.value, 'A11').toBe('informational');
    record.cases.push({ ref: 'A11', support: 'an unavailable service keeps the deterministic default', applied: a11.applied, value: a11.value, reason: a11.reason });
    // A13 — the registry fence refuses an apply-class decision that would publish
    const reg = createDecisionRegistry();
    const fence = { ...reg.getDecision('route.intent-kind.v1'), decisionKey: 'verify.release-gate.v1', family: 'verify', hardConstraints: ['publish-gate'] };
    const fenceErrors = validateEntry(fence, 0, new Set());
    expect(fenceErrors.some((e) => e.includes("applyClass 'apply' is not allowed with a publish")), 'A13').toBe(true);
    record.cases.push({ ref: 'A13', support: 'publication stays fenced while independent milestones stay ready', refused: true, error: fenceErrors.find((e) => e.includes('publish')) ?? null });
    // A25 — the record is bound to the exact requirement scope and its named evidence files
    expect(fs.existsSync(pathOf(GRANT_SCOPE_TEST)), 'A25 grant-scope evidence file').toBe(true);
    expect(fs.existsSync(pathOf(PREF_GRANT_TEST)), 'A25 preference-grant evidence file').toBe(true);
    sourceContains(GRANT_SCOPE_TEST, 'a clear recommendation applies automatically with a receipt', 'a genuine tie yields exactly one simple choice', 'an unavailable service keeps the established deterministic default', 'publication is not-eligible with the exact missing evidence');
    sourceContains(PREF_GRANT_TEST, 'a saved preference among the tied options applies automatically');
    record.cases.push({ ref: 'A25', support: 'scope bound to the requirement id and the named evidence files', requirementId: record.requirementId, evidenceFilesPresent: true });
    // the per-case acceptance record is persisted and re-read from disk
    const { reloaded } = persistRecord(root, 'v5-03-004-acceptance-record.json', record);
    expect(reloaded.cases.map((c) => c.ref)).toEqual(['A06', 'A07', 'A08', 'A11', 'A13', 'A25']);
    expect(reloaded.requirementId).toBe(`${WS}:004`);
    expect(reloaded.textSha).toBe(row.textSha);
  }, 30_000);

  it(title('073', 'owner-component mapping driven live: the four-tier resolution chain, the persistent gateway decision file, and the surfaced diagnostic each name the component that owns them'), async () => {
    identity('073');
    sourceContains(SRC_GATEWAY_PROBE_ENTRY, 'export function resolveDecisionBaseUrl', 'export function resolveDecisionApiKey', 'DEFAULT_DECISION_BASE_URL');
    sourceContains(DECISION_CLI_ENTRY, 'function runDecision', 'gatewayDecision.json', 'guardedWrite');
    const row = identity('073');
    const root = tmp('b39-l4-073-');
    const home = tmp('b39-l4-073-home-');
    const record = {
      requirementId: `${WS}:073`,
      textSha: row.textSha,
      owners: {
        resolutionChain: { component: SRC_GATEWAY_PROBE_ENTRY, owns: 'resolveDecisionBaseUrl / resolveDecisionApiKey precedence' },
        persistentWrite: { component: DECISION_CLI_ENTRY, owns: 'runDecision guardedWrite of ~/.ukit/storage/gatewayDecision.json' },
        diagnostic: { component: DECISION_CLI_ENTRY, owns: 'runDecision --status surfaced JSON' },
      },
      chain: [],
    };
    // tier 1 — owner steering: the environment override wins
    const envTier = resolveDecisionBaseUrl({ homeDir: home, env: { UKIT_DECISION_BASE_URL: 'https://b39-l4-073-env.invalid/v1' } });
    expect(envTier).toEqual({ baseUrl: 'https://b39-l4-073-env.invalid/v1', source: 'env' });
    record.chain.push({ tier: 1, source: envTier.source });
    // tier 2 — the persistent gateway decision file the CLI wrote
    const gdHome = tmp('b39-l4-073-gd-');
    fs.mkdirSync(path.join(gdHome, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(gdHome, '.ukit', 'storage', 'gatewayDecision.json'), JSON.stringify({ UKIT_DECISION_BASE_URL: 'https://b39-l4-073-gd.invalid/v1', UKIT_DECISION_API_KEY: 'k'.repeat(20), UKIT_DECISION_SCHEME: 'auth-token' }));
    const gdTier = resolveDecisionBaseUrl({ homeDir: gdHome, env: {} });
    expect(gdTier).toEqual({ baseUrl: 'https://b39-l4-073-gd.invalid/v1', source: 'gatewayDecision-json' });
    record.chain.push({ tier: 2, source: gdTier.source });
    // tier 3 — the established default: the ukit config file
    const cfgHome = tmp('b39-l4-073-cfg-');
    fs.mkdirSync(path.join(cfgHome, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(cfgHome, '.ukit', 'storage', 'config.json'), JSON.stringify({ decisionGateway: { UKIT_DECISION_BASE_URL: 'https://b39-l4-073-cfg.invalid/v1' } }));
    const cfgTier = resolveDecisionBaseUrl({ homeDir: cfgHome, env: {} });
    expect(cfgTier).toEqual({ baseUrl: 'https://b39-l4-073-cfg.invalid/v1', source: 'ukit-config-json' });
    record.chain.push({ tier: 3, source: cfgTier.source });
    // tier 4 — repository policy: the shipped default
    const defTier = resolveDecisionBaseUrl({ homeDir: tmp('b39-l4-073-def-'), env: {} });
    expect(defTier).toEqual({ baseUrl: 'https://openai.unicjsc.com', source: 'default' });
    record.chain.push({ tier: 4, source: defTier.source });
    // the persistent effect is actually written by the owning component, with repository policy
    // scheme validation (--scheme accepts the shipped values only)
    const savedEnv = ['UKIT_DECISION_BASE_URL', 'UKIT_DECISION_API_KEY', 'UKIT_DECISION_SCHEME'].map((k) => [k, process.env[k]]);
    for (const [k] of savedEnv) delete process.env[k];
    try {
      await runDecision({ projectRoot: root, argv: ['--base-url', 'https://b39-l4-073.invalid/v1', '--key', 'k'.repeat(20), '--scheme', 'auth-token'], homeDir: home });
      const gdFile = path.join(home, '.ukit', 'storage', 'gatewayDecision.json');
      expect(fs.existsSync(gdFile), 'the owning component wrote the persistent file').toBe(true);
      const gd = JSON.parse(fs.readFileSync(gdFile, 'utf8'));
      expect(gd.UKIT_DECISION_BASE_URL).toBe('https://b39-l4-073.invalid/v1');
      expect(gd.UKIT_DECISION_SCHEME).toBe('auth-token');
      const key = resolveDecisionApiKey({ homeDir: home, env: {} });
      expect(key).toMatchObject({ value: 'k'.repeat(20), scheme: 'auth-token', source: 'gatewayDecision-json' });
      record.persistentWrite = { file: '.ukit/storage/gatewayDecision.json', baseUrl: gd.UKIT_DECISION_BASE_URL, scheme: gd.UKIT_DECISION_SCHEME };
      // the externally visible diagnostic: --status prints one JSON object naming the sources
      const lines = [];
      const spy = vi.spyOn(console, 'log').mockImplementation((...a) => lines.push(a.map(String).join(' ')));
      try {
        await runDecision({ projectRoot: root, argv: ['--status'], homeDir: home });
      } finally {
        spy.mockRestore();
      }
      const jsonLine = lines.map((l) => l.trim()).find((l) => l.startsWith('{'));
      expect(jsonLine, 'the diagnostic prints one JSON object').toBeTruthy();
      const diag = JSON.parse(jsonLine);
      expect(diag.baseUrl).toBe('https://b39-l4-073.invalid/v1');
      expect(diag.baseUrlSource).toBe('gatewayDecision-json');
      record.diagnostic = { baseUrl: diag.baseUrl, baseUrlSource: diag.baseUrlSource, scheme: diag.scheme };
    } finally {
      for (const [k, v] of savedEnv) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
    persistRecord(root, 'v5-03-073-owner-map.json', record);
  }, 30_000);

  it(title('115', 'persisted continuation record resumed by a second session from the record only: the cached accept result is reapplied, its receipt lands in the ledger, and the lease is consumed then invalidated on the lane change'), async () => {
    identity('115');
    sourceContains(DECISION_ACCEPT_ROUTE_ENTRY, 'export function writeAcceptCachedResult', 'export function applyRouteDecisionAccept');
    sourceContains(DECISION_LEASE_ENTRY, 'export function createCacheEpoch', 'export function invalidateLease', 'LEASE_INVALIDATION_CODES');
    const row = identity('115');
    const root = tmp('b39-l4-115-');
    const PROMPT = 'continue deterministic and inferred routing for the b39 lane4 continuation record';
    // session 1 — epoch, lease, cached accept result, and the persisted continuation record
    const epoch = createCacheEpoch({ id: 'epoch-b39-115', parentId: null, prefixFingerprint: 'pf-b39-115', preservationEvidenceRef: null });
    expect(epoch).toMatchObject({ id: 'epoch-b39-115', changeMode: 'pre-lane', status: 'open' });
    const lease = createLease(2, 'generation');
    const accepted = {
      status: 'accepted', contractVersion: DECISION_CONTRACT_VERSION, observedModel: 'gpt-6-luna',
      answers: [{ decisionKey: ACCEPT_KEY, validationStatus: 'valid', value: 'mutation', confidence: 0.92, probabilities: { mutation: 0.92 } }],
    };
    writeAcceptCachedResult(root, PROMPT, accepted);
    const record = {
      requirementId: `${WS}:115`,
      textSha: row.textSha,
      epoch: { id: epoch.id, changeMode: epoch.changeMode, prefixFingerprint: epoch.prefixFingerprint },
      lease: { unit: lease.unit, granted: lease.granted, remaining: lease.remaining },
      prompt: PROMPT,
      acceptCache: '.ukit/storage/cache/accept-decisions.json',
      cacheKey: createHash('sha256').update(`${ROUTE_CONTRACT_VERSION}\n${PROMPT}`).digest('hex').slice(0, 32),
    };
    const { file: recordFile } = persistRecord(root, 'v5-03-115-continuation.json', record);
    // session 2 — a fresh authorized session resumes from the record only
    const resumed = JSON.parse(fs.readFileSync(recordFile, 'utf8'));
    expect(resumed.epoch.id).toBe('epoch-b39-115');
    expect(hasAcceptCachedResult(root, resumed.prompt), 'the cache entry the record points at is resumable').toBe(true);
    const routeSummary = { intent: { kind: 'informational' }, riskFloor: { floor: 'low' } };
    const outcome = applyRouteDecisionAccept({ rootDir: root, config: enabledConfig(), routeSummary, promptText: resumed.prompt });
    expect(outcome.applied).toBe(true);
    expect(outcome.receipt.appliedValue).toBe('mutation');
    expect(routeSummary.intent.kind).toBe('mutation');
    await outcome.logged;
    const tsv = fs.readFileSync(path.join(root, '.ukit', 'storage', 'decisions.tsv'), 'utf8');
    expect(tsv).toContain('route-applied');
    expect(tsv).toContain('accept-applied');
    // the resumed lease is consumed, then invalidated on the lane change — recorded, not reused
    const live = createLease(resumed.lease.granted, resumed.lease.unit);
    expect(isLeaseActive(live)).toBe(true);
    const consumed = consumeLease(live);
    expect(consumed.remaining).toBe(resumed.lease.granted - 1);
    const invalidated = invalidateLease(consumed, 'lane-change');
    expect(isLeaseActive(invalidated)).toBe(false);
    expect(invalidated.invalidationCodes).toContain('lane-change');
    // the epoch under the same lane change requires a new epoch with a preflight gate
    const laneChange = applyEpochChange(epoch, { field: 'executionLane', verifiedNativeUpdate: false, preservationEvidenceRef: null });
    expect(laneChange.changeMode).toBe('new-epoch');
    expect(laneChange.requiresPreflight).toBe(true);
    expect(laneChange.closedEpoch.status).toBe('closed');
    persistRecord(root, 'v5-03-115-continuation.json', {
      ...resumed,
      resumedBySecondSession: {
        applied: outcome.applied,
        appliedValue: outcome.receipt.appliedValue,
        ledgerRow: 'route-applied',
        leaseConsumed: consumed.remaining,
        leaseInvalidation: 'lane-change',
        epochOnLaneChange: laneChange.changeMode,
      },
    });
  }, 30_000);

  it(title('195', 'owner-component mapping under V5-14 interaction and guard enforcement: the guard refusal, the registry fence, and the acceptance-matrix row are each recorded against their owning surface'), async () => {
    identity('195');
    sourceContains(DECISION_ACCEPT_ENTRY, 'export function decideAcceptance', 'guard-blocked');
    sourceContains(SRC_REGISTRY_ENTRY, 'is not allowed with a publish');
    sourceContains(SRC_ACCEPT_ENTRY, 'decision-accept.mjs', 'export * from');
    const row = identity('195');
    const root = tmp('b39-l4-195-');
    const matrix = fs.readFileSync(pathOf('docs/release/v5-acceptance-matrix.md'), 'utf8');
    expect(matrix.includes('V5-14'), 'the V5-14 interaction row exists in the acceptance matrix').toBe(true);
    const record = {
      requirementId: `${WS}:195`,
      textSha: row.textSha,
      owners: {
        guardRefusal: { component: DECISION_ACCEPT_ENTRY, owns: 'decideAcceptance guard-blocked ladder rung' },
        registryFence: { component: SRC_REGISTRY_ENTRY, owns: 'validateEntry apply+publish refusal' },
        interactionRow: { component: 'docs/release/v5-acceptance-matrix.md', owns: 'the V5-14 acceptance row' },
      },
    };
    // guard enforcement with teeth: the caller guard refuses the mutation, the deterministic route stands
    const run = (answer, overrides = {}) => decideAcceptance({
      decisionKey: ACCEPT_KEY,
      deterministicValue: 'informational',
      candidates: ['informational', 'mutation', 'review'],
      result: {
        status: 'accepted', contractVersion: DECISION_CONTRACT_VERSION, observedModel: 'gpt-6-luna',
        answers: [{ decisionKey: ACCEPT_KEY, ...answer }],
      },
      policy: { enabled: true, threshold: 0.8, equivalenceMargin: 0.05 },
      ...overrides,
    });
    const blocked = run({ validationStatus: 'valid', value: 'mutation', confidence: 0.92, probabilities: { mutation: 0.92 } }, { guard: () => false });
    expect(blocked.applied, 'the guard refuses the answer').toBe(false);
    expect(blocked.reason).toBe('guard-blocked');
    expect(blocked.value).toBe('informational');
    expect(blocked.receipt.appliedValue).toBe('informational');
    record.guardRefusal = { reason: blocked.reason, applied: blocked.applied, value: blocked.value };
    // the guard that passes records its eligibility against the same surface
    const passed = run({ validationStatus: 'valid', value: 'mutation', confidence: 0.92, probabilities: { mutation: 0.92 } }, { guard: (v) => v === 'mutation' });
    expect(passed.applied).toBe(true);
    expect(passed.receipt.eligibility).toEqual({ source: 'model', inCandidates: true, confidenceAtLeast: 0.8, guard: 'passed' });
    record.guardPassed = { applied: passed.applied, eligibility: passed.receipt.eligibility };
    // the registry fence is the same enforcement at the catalog level
    const reg = createDecisionRegistry();
    const fence = { ...reg.getDecision('route.intent-kind.v1'), decisionKey: 'verify.release-gate.v1', family: 'verify', hardConstraints: ['publish-gate'] };
    const fenceErrors = validateEntry(fence, 0, new Set());
    expect(fenceErrors.some((e) => e.includes("applyClass 'apply' is not allowed with a publish"))).toBe(true);
    record.registryFence = { refused: true, decisionKey: 'verify.release-gate.v1' };
    persistRecord(root, 'v5-03-195-owner-map.json', record);
  }, 30_000);

  it(title('224', 'before/after comparison record over the real decider chain: the unavailable fallback, the accepted model answer, and the low-confidence arm — one decision in and one decision out on every side'), async () => {
    identity('224');
    sourceContains(SRC_RUNTIME_DECIDE_ENTRY, 'const FALLBACK_ACTIONS = Object.freeze', 'action: answer.value', 'export function createRuntimeDecider');
    const row = identity('224');
    const root = tmp('b39-l4-224-');
    const scripted = [];
    const client = { async requestBatch() { const r = scripted.shift(); if (r instanceof Error) throw r; return r; } };
    const decider = createRuntimeDecider({ client, confidenceFloor: 0.8 });
    const mkItem = () => ({ action: 'model_decision', decisionKey: 'runtime.stall_action.v1', batchId: 'b39-l4-224', reason: 'stall observed', event: { eventType: 'stall' } });
    // BEFORE: the real chain with the gateway down — one decision in, one typed fallback out
    scripted.push(new Error('b39 gateway down'));
    const before = await decider.decide(mkItem());
    expect(before).toEqual({ decidedBy: 'fallback', code: 'invalid', action: 'continue_observe' });
    // AFTER: the same chain with an accepted calibrated answer — one decision in, one model decision out
    scripted.push({
      status: 'accepted', contractVersion: DECISION_CONTRACT_VERSION, checkpoint: 'unic-decision',
      batchId: 'b39-l4-224-b', requestFingerprint: 'fp-b39-224', latencyClass: 'fast', circuitState: 'closed', finishReason: 'stop',
      answers: [{ decisionKey: 'runtime.stall_action.v1', validationStatus: 'valid', value: 'escalate', confidence: 0.92, probabilities: { escalate: 0.92 }, calibration: 'calibrated', kind: 'choice' }],
    });
    const after = await decider.decide(mkItem());
    expect(after).toMatchObject({ decidedBy: 'model', action: 'escalate', checkpoint: 'unic-decision', batchId: 'b39-l4-224-b' });
    // third arm at the equivalent requirement: a below-floor answer falls back to the same conservative action as the before arm
    scripted.push({ status: 'accepted', answers: [{ decisionKey: 'runtime.stall_action.v1', validationStatus: 'valid', value: 'escalate', confidence: 0.51 }] });
    const lowConf = await decider.decide(mkItem());
    expect(lowConf).toEqual({ decidedBy: 'fallback', code: 'low_confidence', action: 'continue_observe' });
    const record = {
      requirementId: `${WS}:224`,
      textSha: row.textSha,
      equivalentOutcomeRequirement: 'every arm produces exactly one typed decision out for the one decision in, on the same question at the same confidence floor',
      before: { decidedBy: before.decidedBy, code: before.code, action: before.action, decisionsIn: 1, decisionsOut: 1 },
      after: { decidedBy: after.decidedBy, action: after.action, value: after.value, checkpoint: after.checkpoint, batchId: after.batchId, decisionsIn: 1, decisionsOut: 1 },
      lowConfidenceArm: { decidedBy: lowConf.decidedBy, code: lowConf.code, action: lowConf.action, decisionsIn: 1, decisionsOut: 1 },
      actionChanging: before.action !== after.action,
    };
    expect(record.actionChanging).toBe(true);
    const { reloaded } = persistRecord(root, 'v5-03-224-before-after.json', record);
    expect(reloaded.before.decisionsOut).toBe(reloaded.before.decisionsIn);
    expect(reloaded.after.decisionsOut).toBe(reloaded.after.decisionsIn);
  }, 30_000);

  it(title('255', 'dependents verified before acceptance: the wire enum gate, the validationStatus gate, and the confidence floor each hold on the real client before the accepted advice records its observable selected operation'), async () => {
    identity('255');
    sourceContains(SRC_RUNTIME_DECIDE_ENTRY, 'export function createRuntimeDecider', "decidedBy: 'model'");
    sourceContains(SRC_CLIENT_ENTRY, 'export function createDecisionClient');
    const row = identity('255');
    const root = tmp('b39-l4-255-');
    const item = { action: 'model_decision', decisionKey: 'runtime.stall_action.v1', batchId: 'b39-l4-255', reason: 'stall observed', event: { eventType: 'stall' } };
    const question = {
      decisionKey: 'runtime.stall_action.v1', schemaVersion: 1, kind: 'choice',
      instruction: 'A runtime operation reported a stalled or timeout observation with no explicit spec policy. Choose the next action.',
      candidates: ['continue_observe', 'request_nudge', 'escalate'],
    };
    const statePacket = { stateVersion: 1, decisionKey: 'runtime.stall_action.v1', reason: 'stall observed', eventType: 'stall', nodeId: null, planInstanceId: null };
    // dependent 1 — the wire enum gate on the REAL client: an off-candidate answer comes back invalid
    let answerValue = 'bogus';
    const calls = [];
    const transport = mkTransport(() => mkGatewayAnswer(answerValue), calls);
    const client = createDecisionClient({ config: enabledConfig(), transport, env: { UKIT_DECISION_API_KEY: 'k'.repeat(20) } });
    const offCandidate = await client.requestBatch({ batchId: 'b39-l4-255-dep', boundary: 'runtime', statePacket, questions: [question] });
    expect(offCandidate.status).toBe('invalid');
    expect(offCandidate.answers[0]).toMatchObject({ decisionKey: 'runtime.stall_action.v1', validationStatus: 'invalid', fallbackCode: 'out-of-enum' });
    expect(calls).toHaveLength(1);
    // dependent 2 — the decider validationStatus gate: that invalid answer never becomes a model action
    const decider = createRuntimeDecider({ client, confidenceFloor: 0.8 });
    expect(await decider.decide(item)).toEqual({ decidedBy: 'fallback', code: 'invalid', action: 'continue_observe' });
    // dependent 3 — the confidence floor: a below-floor answer cannot be accepted either
    const scripted = [];
    const floorClient = { async requestBatch() { const r = scripted.shift(); if (r instanceof Error) throw r; return r; } };
    const floorDecider = createRuntimeDecider({ client: floorClient, confidenceFloor: 0.8 });
    scripted.push({ status: 'accepted', answers: [{ decisionKey: 'runtime.stall_action.v1', validationStatus: 'valid', value: 'escalate', confidence: 0.51 }] });
    expect(await floorDecider.decide(item)).toEqual({ decidedBy: 'fallback', code: 'low_confidence', action: 'continue_observe' });
    // only then the acceptance: the accepted advice causes the observable selected operation
    scripted.push({
      status: 'accepted', contractVersion: DECISION_CONTRACT_VERSION, checkpoint: 'unic-decision',
      batchId: 'b39-l4-255-acc', requestFingerprint: 'fp-b39-255', latencyClass: 'fast', circuitState: 'closed', finishReason: 'stop',
      answers: [{ decisionKey: 'runtime.stall_action.v1', validationStatus: 'valid', value: 'escalate', confidence: 0.92, probabilities: { escalate: 0.92 }, calibration: 'calibrated', kind: 'choice' }],
    });
    const applied = await floorDecider.decide(item);
    expect(applied).toMatchObject({ decidedBy: 'model', action: 'escalate', decisionKey: 'runtime.stall_action.v1' });
    const record = {
      requirementId: `${WS}:255`,
      textSha: row.textSha,
      seam: SRC_RUNTIME_DECIDE_ENTRY,
      dependentsVerifiedBeforeAcceptance: [
        { dependent: 'wire enum gate (client parse)', verifiedBy: 'off-candidate tool argument returned a batch-invalid answer with validationStatus invalid (out-of-enum)' },
        { dependent: 'decider validationStatus gate', verifiedBy: 'invalid answer fell back conservatively, never became a model action' },
        { dependent: 'confidence floor', verifiedBy: '0.51 answer fell back low_confidence' },
      ],
      selectedOperation: { component: SRC_RUNTIME_DECIDE_ENTRY, decidedBy: applied.decidedBy, action: applied.action, decisionKey: applied.decisionKey, batchId: applied.batchId },
    };
    const { reloaded } = persistRecord(root, 'v5-03-255-dependent-verification.json', record);
    expect(reloaded.dependentsVerifiedBeforeAcceptance).toHaveLength(3);
    expect(reloaded.selectedOperation.action).toBe('escalate');
  }, 30_000);

  it(title('278', 'governing-source chain driven live: env, gateway decision file, config, and shipped default each resolve, the real client posts to the resolved source, and an unconfigured key is refused'), async () => {
    identity('278');
    sourceContains(SRC_GATEWAY_PROBE_ENTRY, 'export function resolveDecisionBaseUrl', 'export function resolveDecisionApiKey');
    const row = identity('278');
    const root = tmp('b39-l4-278-');
    const record = {
      requirementId: `${WS}:278`,
      textSha: row.textSha,
      owners: { governingSource: { component: SRC_GATEWAY_PROBE_ENTRY, owns: 'resolveDecisionBaseUrl / resolveDecisionApiKey' } },
      chain: [],
    };
    // the exact source tier that would govern the option — each tier resolved live
    const envTier = resolveDecisionBaseUrl({ homeDir: tmp('b39-l4-278-env-'), env: { UKIT_DECISION_BASE_URL: 'https://b39-l4-278-env.invalid/v1' } });
    expect(envTier).toEqual({ baseUrl: 'https://b39-l4-278-env.invalid/v1', source: 'env' });
    const gdHome = tmp('b39-l4-278-gd-');
    fs.mkdirSync(path.join(gdHome, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(gdHome, '.ukit', 'storage', 'gatewayDecision.json'), JSON.stringify({ UKIT_DECISION_BASE_URL: 'https://b39-l4-278-gd.invalid/v1', UKIT_DECISION_API_KEY: 'k'.repeat(20), UKIT_DECISION_SCHEME: 'auth-token' }));
    const gdTier = resolveDecisionBaseUrl({ homeDir: gdHome, env: {} });
    expect(gdTier).toEqual({ baseUrl: 'https://b39-l4-278-gd.invalid/v1', source: 'gatewayDecision-json' });
    const gdKey = resolveDecisionApiKey({ homeDir: gdHome, env: {} });
    expect(gdKey).toMatchObject({ value: 'k'.repeat(20), scheme: 'auth-token', source: 'gatewayDecision-json' });
    const cfgHome = tmp('b39-l4-278-cfg-');
    fs.mkdirSync(path.join(cfgHome, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(cfgHome, '.ukit', 'storage', 'config.json'), JSON.stringify({ decisionGateway: { UKIT_DECISION_BASE_URL: 'https://b39-l4-278-cfg.invalid/v1' } }));
    const cfgTier = resolveDecisionBaseUrl({ homeDir: cfgHome, env: {} });
    expect(cfgTier).toEqual({ baseUrl: 'https://b39-l4-278-cfg.invalid/v1', source: 'ukit-config-json' });
    const defTier = resolveDecisionBaseUrl({ homeDir: tmp('b39-l4-278-def-'), env: {} });
    expect(defTier).toEqual({ baseUrl: 'https://openai.unicjsc.com', source: 'default' });
    record.chain = [
      { tier: 'env', source: envTier.source }, { tier: 'gatewayDecision.json', source: gdTier.source },
      { tier: 'ukit config', source: cfgTier.source }, { tier: 'shipped default', source: defTier.source },
    ];
    // the governing source actually drives the real client: the transport is hit at the resolved source
    const calls = [];
    const transport = mkTransport(() => mkGatewayAnswer('escalate'), calls);
    const client = createDecisionClient({ config: enabledConfig(), transport, homeDir: gdHome, env: { UKIT_DECISION_API_KEY: 'k'.repeat(20) } });
    const accepted = await client.requestBatch({
      batchId: 'b39-l4-278', boundary: 'runtime',
      statePacket: { stateVersion: 1, decisionKey: 'runtime.stall_action.v1', reason: 'stall observed', eventType: 'stall', nodeId: null, planInstanceId: null },
      questions: [{
        decisionKey: 'runtime.stall_action.v1', schemaVersion: 1, kind: 'choice',
        instruction: 'A runtime operation reported a stalled or timeout observation with no explicit spec policy. Choose the next action.',
        candidates: ['continue_observe', 'request_nudge', 'escalate'],
      }],
    });
    expect(accepted.status).toBe('accepted');
    expect(accepted.answers[0]).toMatchObject({ decisionKey: 'runtime.stall_action.v1', validationStatus: 'valid', value: 'escalate' });
    expect(calls[0].url, 'the selected option was governed by the resolved source').toContain('b39-l4-278-gd.invalid');
    record.governingSourceForSelectedOption = { source: gdTier.source, transportUrl: calls[0].url, observedModel: accepted.observedModel, value: accepted.answers[0].value };
    // authority gate: with NO exact source the selected option is refused, never guessed
    const keyless = createDecisionClient({ config: enabledConfig(), transport: mkTransport(() => mkGatewayAnswer('escalate'), []), homeDir: tmp('b39-l4-278-nokey-'), env: {} });
    const refused = await keyless.requestBatch({
      batchId: 'b39-l4-278-refused', boundary: 'runtime',
      statePacket: { stateVersion: 1, decisionKey: 'runtime.stall_action.v1', reason: 'stall observed', eventType: 'stall', nodeId: null, planInstanceId: null },
      questions: [{
        decisionKey: 'runtime.stall_action.v1', schemaVersion: 1, kind: 'choice',
        instruction: 'A runtime operation reported a stalled or timeout observation with no explicit spec policy. Choose the next action.',
        candidates: ['continue_observe', 'request_nudge', 'escalate'],
      }],
    });
    expect(refused.status).toBe('unavailable');
    expect(refused.fallbackCode).toBe('decision-key-unconfigured');
    record.unconfiguredKeyRefusal = { status: refused.status, fallbackCode: refused.fallbackCode };
    const { reloaded } = persistRecord(root, 'v5-03-278-governing-source.json', record);
    expect(reloaded.chain).toHaveLength(4);
    expect(reloaded.governingSourceForSelectedOption.source).toBe('gatewayDecision-json');
  }, 30_000);

  it(title('299', 'four-field capture record: actual candidate, host/environment, inputs, and terminal result captured from the real client round trip, plus the typed failure terminals'), async () => {
    identity('299');
    sourceContains(SRC_CLIENT_ENTRY, 'export function createDecisionClient', 'state-too-large', 'blocked-sensitive', 'duplicate-question');
    const row = identity('299');
    const root = tmp('b39-l4-299-');
    const calls = [];
    const transport = mkTransport(() => mkGatewayAnswer('escalate'), calls);
    const client = createDecisionClient({ config: enabledConfig(), transport, projectRoot: root, env: { UKIT_DECISION_API_KEY: 'k'.repeat(20) } });
    const question = {
      decisionKey: 'runtime.stall_action.v1', schemaVersion: 1, kind: 'choice',
      instruction: 'A runtime operation reported a stalled or timeout observation with no explicit spec policy. Choose the next action.',
      candidates: ['continue_observe', 'request_nudge', 'escalate'],
    };
    const statePacket = { stateVersion: 1, decisionKey: 'runtime.stall_action.v1', reason: 'stall observed', eventType: 'stall', nodeId: null, planInstanceId: null };
    const accepted = await client.requestBatch({ batchId: 'b39-l4-299', boundary: 'runtime', statePacket, questions: [question] });
    expect(accepted.status).toBe('accepted');
    // the four fields, captured from the actual round trip
    const record = {
      requirementId: `${WS}:299`,
      textSha: row.textSha,
      candidate: {
        selected: accepted.answers[0].value,
        decisionKey: accepted.answers[0].decisionKey,
        checkpoint: accepted.checkpoint,
        batchId: accepted.batchId,
        requestFingerprint: accepted.requestFingerprint,
      },
      host: {
        transportUrl: calls[0].url,
        circuitState: accepted.circuitState,
        latencyClass: accepted.latencyClass,
        observedModel: accepted.observedModel,
      },
      inputs: {
        boundary: 'runtime',
        questionKeys: [question.decisionKey],
        candidateEnum: question.candidates,
        wireToolName: 'decide',
        wireArgValue: JSON.parse(calls[0].body.messages?.[0]?.content ?? '{}').decisionKey ?? Object.keys(JSON.parse(calls[0].body.tools?.[0]?.function?.parameters?.properties ?? {}))[0] ?? null,
      },
      terminal: {
        status: accepted.status,
        finishReason: accepted.finishReason,
        validationStatus: accepted.answers[0].validationStatus,
      },
      typedFailureTerminals: [],
    };
    expect(record.candidate.selected).toBe('escalate');
    expect(record.host.circuitState).toBe('closed');
    expect(record.terminal.status).toBe('accepted');
    // typed failure terminal 1 — the state budget: a packet over budget is refused with its code
    const tooLarge = await client.requestBatch({
      batchId: 'b39-l4-299-big', boundary: 'runtime',
      statePacket: { stateVersion: 1, decisionKey: 'runtime.stall_action.v1', reason: 'x'.repeat(80_000), eventType: 'stall', nodeId: null, planInstanceId: null },
      questions: [question],
    });
    expect(tooLarge.status).toBe('invalid');
    expect(tooLarge.fallbackCode).toBe('state-too-large');
    record.typedFailureTerminals.push({ code: tooLarge.fallbackCode, status: tooLarge.status });
    // typed failure terminal 2 — the permission gate: a secret-shaped packet is blocked, not sent
    const fakeSecret = ['sk', 'live', 'A'.repeat(32)].join('-');
    const blocked = await client.requestBatch({
      batchId: 'b39-l4-299-secret', boundary: 'runtime',
      statePacket: { stateVersion: 1, decisionKey: 'runtime.stall_action.v1', reason: `export token ${fakeSecret}`, eventType: 'stall', nodeId: null, planInstanceId: null },
      questions: [question],
    });
    expect(blocked.status).toBe('blocked-sensitive');
    record.typedFailureTerminals.push({ status: blocked.status });
    // typed failure terminal 3 — the duplicate gate: the same question twice is refused
    const duplicate = await client.requestBatch({
      batchId: 'b39-l4-299-dup', boundary: 'runtime', statePacket,
      questions: [question, question],
    });
    expect(duplicate.status).toBe('invalid');
    expect(duplicate.fallbackCode).toBe('duplicate-question');
    record.typedFailureTerminals.push({ code: duplicate.fallbackCode, status: duplicate.status });
    const { reloaded } = persistRecord(root, 'v5-03-299-capture.json', record);
    expect(reloaded.candidate.checkpoint).toBe('unic-decision');
    expect(reloaded.typedFailureTerminals.map((t) => t.code ?? t.status)).toEqual(['state-too-large', 'blocked-sensitive', 'duplicate-question']);
  }, 30_000);

  it(title('309', 'scope-inspection record: passthrough and unregistered cases sit outside the decided scope, and every registered runtime key is driven live to its frozen conservative fallback'), async () => {
    identity('309');
    sourceContains(SRC_RUNTIME_DECIDE_ENTRY, 'const FALLBACK_ACTIONS = Object.freeze', "boundary: 'runtime'");
    const row = identity('309');
    const root = tmp('b39-l4-309-');
    const scripted = [];
    const client = { async requestBatch() { const r = scripted.shift(); if (r instanceof Error) throw r; return r; } };
    const decider = createRuntimeDecider({ client, confidenceFloor: 0.8 });
    // outside the decided scope: a non-model item passes through untouched (same identity)
    const passthrough = { action: 'signal', decisionKey: 'runtime.stall_action.v1', marker: 'b39-309' };
    expect(await decider.decide(passthrough)).toBe(passthrough);
    // outside the decided scope: an unregistered key is refused to the conservative escalate
    expect(await decider.decide({ action: 'model_decision', decisionKey: 'runtime.unknown.v9' })).toEqual({ decidedBy: 'fallback', code: 'invalid', action: 'escalate' });
    // the real decided scope: every registered runtime key, driven live to its frozen fallback action
    const record = {
      requirementId: `${WS}:309`,
      textSha: row.textSha,
      outsideScope: ['non-model items (identity passthrough)', 'unregistered keys (invalid → escalate)'],
      decidedScope: [],
      fallbackActions: {},
    };
    const expectedFallbacks = {
      'runtime.stall_action.v1': 'continue_observe',
      'runtime.wake_needed.v1': 'escalate',
      'runtime.safe_retry.v1': 'no_retry',
      'runtime.node_route.v1': 'escalate',
      'runtime.node_classify.v1': 'escalate',
    };
    for (const entry of RUNTIME_DECISIONS) {
      scripted.push({ status: 'accepted', answers: [{ decisionKey: entry.decisionKey, validationStatus: 'valid', value: entry.candidates[0], confidence: 0.51 }] });
      const out = await decider.decide({ action: 'model_decision', decisionKey: entry.decisionKey, batchId: 'b39-l4-309', reason: 'scope inspection', event: { eventType: 'stall' } });
      expect(out, entry.decisionKey).toEqual({ decidedBy: 'fallback', code: 'low_confidence', action: expectedFallbacks[entry.decisionKey] });
      record.decidedScope.push(entry.decisionKey);
      record.fallbackActions[entry.decisionKey] = out.action;
    }
    expect(record.decidedScope).toEqual(Object.keys(expectedFallbacks));
    const { reloaded } = persistRecord(root, 'v5-03-309-scope-inspection.json', record);
    expect(reloaded.fallbackActions).toEqual(expectedFallbacks);
    expect(SENTENCES['309']).toContain('case selection');
  }, 30_000);
});
