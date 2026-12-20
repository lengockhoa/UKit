// @test-size large — honest resource profile: 6 row drives over the real decision plane
// (template_project/.claude/ukit/index/decision-accept*.mjs + unic-decision.mjs, the shipped
// src/decision surfaces they re-export, and the execution-ledger decisions.tsv writer). All state
// lives in per-test temp project roots (real accept-decisions.json / decisions.tsv files); the
// gateway is faked in-process, no sleeps, no network, no process.env mutation.
//
// Batch 38 lane 3 (pool-plan §"Lane 3 — Sol-review admission + Auto Decision recorded evidence
// artifacts", part c/3): the lane's 6 V5-03 rows. Companion files: lane3-admission-v501.test.js
// (rows 056…249) and lane3-admission-v501-b.test.js (rows 270…293) — the V5-01 rows are split
// across two files only because the enforced audit gate caps a file at 10 it() cases. Every title
// byte-contains `[V5-03:NNN]` and the exact master sentence; the identity bar
// (sha16(sentence) === ledger textSha, flip-safe gap tie) is asserted in-test via expectRowIdentity.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  ACCEPT_FALLBACK_REASONS, ACCEPT_RECEIPT_VERSION, decideAcceptance, resolveAcceptPolicy,
} from '../../../template_project/.claude/ukit/index/decision-accept.mjs';
import {
  ACCEPT_KEY, applyRouteDecisionAccept, buildAcceptBatch, hasAcceptCachedResult, writeAcceptCachedResult,
} from '../../../template_project/.claude/ukit/index/decision-accept-route.mjs';
import { ROUTE_CONTRACT_VERSION } from '../../../template_project/.claude/ukit/index/route-resolver.mjs';
import {
  COMBINED_TOOL, DECISION_CONTRACT_VERSION, encodeBatch, observedModelOf, PROBABILITY_SUFFIX,
} from '../../../template_project/.claude/ukit/index/unic-decision.mjs';
import { createRuntimeDecider, RUNTIME_DECISIONS } from '../../../src/decision/runtimeDecide.js';
import { createDecisionRegistry, DECISION_REGISTRY } from '../../../src/decision/registry.js';
import {
  SENTENCES, DECISION_ACCEPT_ENTRY, DECISION_ACCEPT_ROUTE_ENTRY, EXECUTION_LEDGER_ENTRY,
  SRC_ACCEPT_ENTRY, SRC_REGISTRY_ENTRY, SRC_RUNTIME_DECIDE_ENTRY, UNIC_DECISION_ENTRY,
  expectRowIdentity, idOf, makeTmpTracker, rowTitle, sourceContains,
} from './helpers-lane3.js';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);

const identity = (itemId) => {
  expect(expect.getState().currentTestName, `${idOf(itemId)} the it() title carries the item id prefix`).toContain(`[${itemId}]`);
  expect(expect.getState().currentTestName, `${idOf(itemId)} the it() title byte-contains the master sentence`).toContain(SENTENCES[itemId]);
  return expectRowIdentity(itemId);
};

const enabledConfig = () => ({
  decisionPlane: { enabled: true, stage: 'default', accept: { enabled: true, confidenceThreshold: 0.8 } },
});

const cacheEntryOf = (root, prompt) => {
  const file = path.join(root, '.ukit', 'storage', 'cache', 'accept-decisions.json');
  const key = createHash('sha256').update(`${ROUTE_CONTRACT_VERSION}\n${prompt}`).digest('hex').slice(0, 32);
  return JSON.parse(fs.readFileSync(file, 'utf8')).entries[key];
};

describe('b38 lane 3 (c/3) — auto-decision recorded evidence artifacts (V5-03)', () => {
  it(rowTitle('V5-03:134', 'owner of the persistent or externally visible effect along ordinary task classification: the accepted route intent is applied and every recorded artifact traces to the component that writes it — the accept cache entry, the mutated intent.kind, and the decisions.tsv receipt each name their owning surface (decision-accept-route applies + logs, execution-ledger appends, decision-accept owns the policy, the shipped src surface re-exports it)'), async () => {
    identity('V5-03:134');
    // the ownership mapping is read off the real sources, then proven by driving the real effect
    sourceContains(DECISION_ACCEPT_ROUTE_ENTRY, 'function acceptCachePath', 'export function writeAcceptCachedResult', 'export function applyRouteDecisionAccept', 'controllerChanged');
    sourceContains(EXECUTION_LEDGER_ENTRY, 'export async function appendDecisionReceipt', "phase: 'decision-plane'", 'decisions.tsv');
    sourceContains(DECISION_ACCEPT_ENTRY, 'export function decideAcceptance', 'export function resolveAcceptPolicy', 'ACCEPT_RECEIPT_VERSION');
    sourceContains(SRC_RUNTIME_DECIDE_ENTRY, 'const FALLBACK_ACTIONS = Object.freeze', 'action: answer.value');
    sourceContains(SRC_ACCEPT_ENTRY, 'decision-accept.mjs', 'export * from');
    const root = tmp('b38-l3-134-');
    const PROMPT = 'classify this b38 lane3 prompt for the route intent decision';
    const result = {
      status: 'accepted',
      contractVersion: DECISION_CONTRACT_VERSION,
      observedModel: 'gpt-6-luna',
      answers: [
        { decisionKey: ACCEPT_KEY, validationStatus: 'valid', value: 'mutation', confidence: 0.92, probabilities: { mutation: 0.92 } },
        { decisionKey: 'route.rigor.v1', validationStatus: 'valid', value: 'R2', confidence: 1 },
      ],
    };
    // artifact 1: the accepted answer persists in the accept cache keyed by contract version + prompt
    writeAcceptCachedResult(root, PROMPT, result);
    const entry = cacheEntryOf(root, PROMPT);
    expect(entry).toMatchObject({ status: 'accepted', contractVersion: DECISION_CONTRACT_VERSION, observedModel: 'gpt-6-luna', controller: null });
    expect(entry.answers, 'the recorded scope keeps only the route intent answer').toEqual([
      { decisionKey: ACCEPT_KEY, validationStatus: 'valid', value: 'mutation', confidence: 0.92, probabilities: { mutation: 0.92 } },
    ]);
    expect(hasAcceptCachedResult(root, PROMPT)).toBe(true);
    expect(hasAcceptCachedResult(root, 'a different prompt was never cached')).toBe(false);
    // artifact 2: the applied receipt mutates the route intent (the externally visible effect)
    const routeSummary = { intent: { kind: 'informational' }, riskFloor: { floor: 'low' } };
    const outcome = applyRouteDecisionAccept({ rootDir: root, config: enabledConfig(), routeSummary, promptText: PROMPT });
    expect(outcome.applied).toBe(true);
    expect(outcome.receipt).toMatchObject({
      receiptVersion: ACCEPT_RECEIPT_VERSION, decisionKey: ACCEPT_KEY, appliedValue: 'mutation',
      previousValue: 'informational', confidence: 0.92, threshold: 0.8, observedModel: 'gpt-6-luna',
      contractVersion: DECISION_CONTRACT_VERSION,
    });
    expect(routeSummary.intent.kind, 'the actual route agrees with the receipt').toBe(outcome.receipt.appliedValue);
    expect(routeSummary.decisionPlane.accept).toBe(outcome.receipt);
    // artifact 3: the receipt lands one row in decisions.tsv via the execution ledger
    await outcome.logged;
    const tsv = fs.readFileSync(path.join(root, '.ukit', 'storage', 'decisions.tsv'), 'utf8');
    expect(tsv).toContain('route-applied');
    expect(tsv).toContain('stage=default');
    expect(tsv).toContain('keys=route.intent-kind.v1');
    expect(tsv).toContain('accept-applied');
    expect(tsv).toContain('prev=informational');
    expect(tsv).toContain('new=mutation');
    expect(tsv).toContain('model=gpt-6-luna');
  }, 30_000);

  it(rowTitle('V5-03:135', 'intake (the route accept batch) and Playbook (the runtime decision batch) compared with what their existing callers legitimately depend on: each batch tags its own boundary, both questions ride the same wire shape (schemaVersion, kind, instruction, candidates) into one combined decide tool, the wire candidates equal the frozen registry catalog, and the disabled/unregistered paths stay deterministic'), async () => {
    identity('V5-03:135');
    sourceContains(UNIC_DECISION_ENTRY, "DECISION_CONTRACT_VERSION = 'decision-contract-1'", "COMBINED_TOOL = 'decide'", 'export function encodeBatch', 'PROBABILITY_SUFFIX');
    sourceContains(SRC_REGISTRY_ENTRY, 'export function createDecisionRegistry', 'export const DECISION_REGISTRY');
    sourceContains(SRC_RUNTIME_DECIDE_ENTRY, "boundary: 'runtime'", 'export function createRuntimeDecider');
    // route-side intake question (the hook asks, family stripped off the wire, probabilities opt-in)
    const batch = buildAcceptBatch({
      routeSummary: { intent: { kind: 'informational' }, executionMode: 'inline', riskFloor: { floor: 'low' } },
      routingContext: { taskClass: 'trivial', intentMode: 'nl', targetFile: 'src/x.js' },
      deadlineMs: 4000,
    });
    expect(batch).toEqual({
      batchId: expect.stringMatching(/^route-accept-[0-9a-z]+$/),
      boundary: 'route',
      deadlineMs: 4000,
      statePacket: { stateVersion: 1, taskClass: 'trivial', intentSignals: ['nl'], targetClass: 'file-target', execution: { mode: 'inline' }, riskSignals: [] },
      questions: [{
        decisionKey: ACCEPT_KEY,
        kind: 'choice',
        instruction: 'Intent kind for the route: informational | mutation | investigation | review | delivery.',
        candidates: ['informational', 'mutation', 'investigation', 'review', 'delivery'],
        askProbabilities: true,
      }],
    });
    // runtime-side Playbook question (what createRuntimeDecider sends to its client)
    const calls = [];
    const client = {
      async requestBatch(args) {
        calls.push(args);
        return { status: 'accepted', answers: [{ decisionKey: 'runtime.stall_action.v1', validationStatus: 'valid', value: 'continue_observe', confidence: 0.9 }] };
      },
    };
    const decider = createRuntimeDecider({ client, confidenceFloor: 0.8 });
    const out = await decider.decide({ action: 'model_decision', decisionKey: 'runtime.stall_action.v1', batchId: 'b38-batch-135', reason: 'stall observed', event: { eventType: 'stall' } });
    expect(out).toMatchObject({ decidedBy: 'model', action: 'continue_observe', decisionKey: 'runtime.stall_action.v1' });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({
      batchId: 'b38-batch-135',
      boundary: 'runtime',
      statePacket: { stateVersion: 1, decisionKey: 'runtime.stall_action.v1', reason: 'stall observed', eventType: 'stall', nodeId: null, planInstanceId: null },
      questions: [{
        decisionKey: 'runtime.stall_action.v1',
        schemaVersion: 1,
        kind: 'choice',
        instruction: 'A runtime operation reported a stalled or timeout observation with no explicit spec policy. Choose the next action.',
        candidates: ['continue_observe', 'request_nudge', 'escalate'],
      }],
    });
    // registry parity: the wire question is exactly the frozen catalog entry the caller depends on
    const reg = createDecisionRegistry([...DECISION_REGISTRY, ...RUNTIME_DECISIONS]);
    expect(reg.getDecision('runtime.stall_action.v1').candidates).toEqual(calls[0].questions[0].candidates);
    expect(reg.getDecision('runtime.stall_action.v1').kind).toBe('choice');
    expect(reg.getDecision('runtime.nonexistent.v9')).toBeNull();
    // shared wire: ONE combined 'decide' tool per batch; the accept question's opt-in rides #probabilities
    const runtimeWire = encodeBatch({ model: 'm-runtime', statePacket: calls[0].statePacket, questions: calls[0].questions });
    expect(runtimeWire.tools).toHaveLength(1);
    expect(runtimeWire.tools[0].function.name).toBe(COMBINED_TOOL);
    expect(Object.keys(runtimeWire.tools[0].function.parameters.properties)).toEqual(['runtime.stall_action.v1']);
    expect(runtimeWire.tools[0].function.parameters.properties['runtime.stall_action.v1'].enum).toEqual(['continue_observe', 'request_nudge', 'escalate']);
    expect(runtimeWire.tools[0].function.parameters.required).toEqual(['runtime.stall_action.v1']);
    expect(runtimeWire.messages[0].role).toBe('user');
    expect(JSON.parse(runtimeWire.messages[0].content).decisionKey).toBe('runtime.stall_action.v1');
    const routeWire = encodeBatch({ model: 'm-route', statePacket: batch.statePacket, questions: batch.questions });
    const props = routeWire.tools[0].function.parameters.properties;
    expect(Object.keys(props)).toEqual([ACCEPT_KEY, `${ACCEPT_KEY}${PROBABILITY_SUFFIX}`]);
    expect(props[`${ACCEPT_KEY}${PROBABILITY_SUFFIX}`].properties.mutation).toEqual({ type: 'number', minimum: 0, maximum: 1 });
    expect(Object.keys(props[`${ACCEPT_KEY}${PROBABILITY_SUFFIX}`].properties)).toEqual(batch.questions[0].candidates);
    expect(routeWire.tools[0].function.parameters.required).toEqual([ACCEPT_KEY]);
    expect(observedModelOf({ model: 'gpt-6-luna' })).toBe('gpt-6-luna');
    expect(observedModelOf({})).toBe('UNKNOWN');
    // caller teeth: an unregistered runtime key stays conservative, a disabled accept never touches the route
    expect(await decider.decide({ action: 'model_decision', decisionKey: 'runtime.unknown.v9' })).toEqual({ decidedBy: 'fallback', code: 'invalid', action: 'escalate' });
    const routeDisabled = { intent: { kind: 'informational' }, riskFloor: { floor: 'low' } };
    const before = JSON.stringify(routeDisabled);
    expect(applyRouteDecisionAccept({ rootDir: tmp('b38-l3-135-off-'), config: { decisionPlane: { enabled: true, stage: 'default' } }, routeSummary: routeDisabled })).toBeNull();
    expect(JSON.stringify(routeDisabled)).toBe(before);
  }, 30_000);

  it(rowTitle('V5-03:325', 'a material ambiguity exercised and focused evidence collected: a 0.51-confidence runtime answer cannot cross the 0.8 floor and falls back conservatively, a resolved answer records the full model evidence, client failures and unavailable batches keep their own codes, non-model items pass through untouched, and a genuine near-tie accept is recorded as one simple choice'), async () => {
    identity('V5-03:325');
    sourceContains(SRC_RUNTIME_DECIDE_ENTRY, 'low_confidence', "decidedBy: 'fallback'", 'continue_observe');
    const scripted = [];
    const client = { async requestBatch() { const r = scripted.shift(); if (r instanceof Error) throw r; return r; } };
    const decider = createRuntimeDecider({ client, confidenceFloor: 0.8 });
    const mkItem = () => ({ action: 'model_decision', decisionKey: 'runtime.stall_action.v1', batchId: 'b38-batch-325', reason: 'stall observed', event: { eventType: 'stall' } });
    // the material ambiguity: low confidence under a hard floor
    scripted.push({ status: 'accepted', answers: [{ decisionKey: 'runtime.stall_action.v1', validationStatus: 'valid', value: 'escalate', confidence: 0.51 }] });
    expect(await decider.decide(mkItem())).toEqual({ decidedBy: 'fallback', code: 'low_confidence', action: 'continue_observe' });
    // the resolved case: the full model evidence is recorded on the decision
    scripted.push({
      status: 'accepted',
      contractVersion: DECISION_CONTRACT_VERSION,
      answers: [{ decisionKey: 'runtime.stall_action.v1', validationStatus: 'valid', value: 'escalate', confidence: 0.92, probabilities: { escalate: 0.92, continue_observe: 0.08 }, calibration: 'calibrated', kind: 'choice' }],
      checkpoint: 'cp-b38-325', batchId: 'b38-batch-325-b', requestFingerprint: 'fp-b38-325', latencyClass: 'fast', circuitState: 'closed', finishReason: 'stop',
    });
    expect(await decider.decide(mkItem())).toEqual({
      decidedBy: 'model',
      decisionKey: 'runtime.stall_action.v1',
      action: 'escalate',
      value: 'escalate',
      kind: 'choice',
      confidence: 0.92,
      probabilities: { escalate: 0.92, continue_observe: 0.08 },
      calibration: 'calibrated',
      checkpoint: 'cp-b38-325',
      batchId: 'b38-batch-325-b',
      requestFingerprint: 'fp-b38-325',
      latencyClass: 'fast',
      circuitState: 'closed',
      finishReason: 'stop',
    });
    // focused evidence for the failure paths: each keeps its own typed code and the conservative action
    scripted.push(new Error('b38 gateway down'));
    expect(await decider.decide(mkItem())).toEqual({ decidedBy: 'fallback', code: 'invalid', action: 'continue_observe' });
    scripted.push({ status: 'unavailable', fallbackCode: 'deadline-exceeded' });
    expect(await decider.decide(mkItem())).toEqual({ decidedBy: 'fallback', code: 'unavailable', action: 'continue_observe' });
    // non-model items pass through untouched; an unregistered key stays conservative-escalate
    const passthrough = { action: 'signal', decisionKey: 'runtime.stall_action.v1', marker: 'b38-keep' };
    expect(await decider.decide(passthrough)).toBe(passthrough);
    expect(await decider.decide({ action: 'model_decision', decisionKey: 'runtime.unknown.v9' })).toEqual({ decidedBy: 'fallback', code: 'invalid', action: 'escalate' });
    // accept-plane ambiguity: a genuine near-tie becomes ONE recorded simple choice, nothing applied
    const outcome = decideAcceptance({
      decisionKey: ACCEPT_KEY,
      deterministicValue: 'informational',
      candidates: ['informational', 'mutation', 'review'],
      result: {
        status: 'accepted', contractVersion: DECISION_CONTRACT_VERSION, observedModel: 'gpt-6-luna',
        answers: [{ decisionKey: ACCEPT_KEY, validationStatus: 'valid', value: 'mutation', confidence: 0.5, probabilities: { informational: 0.5, mutation: 0.5 } }],
      },
      policy: { enabled: true, threshold: 0.8, equivalenceMargin: 0.05 },
    });
    expect(outcome.applied).toBe(false);
    expect(outcome.reason).toBe('equivalent-options');
    expect(outcome.choice).toEqual({
      kind: 'simple-choice',
      recommended: 'informational',
      difference: { gap: 0, scores: { informational: 0.5, mutation: 0.5 } },
      options: [{ value: 'informational', recommended: true }, { value: 'mutation', recommended: false }],
    });
    expect(outcome.receipt.appliedValue).toBe('informational');
  }, 30_000);

  it(rowTitle('V5-03:327', 'applicable source, revision, caller, and proof recorded in A13: the saved-preference, model, and uncalibrated receipts each carry the receipt version, the contract revision, the caller decision key, the threshold, and the confidence that proved (or shadowed) eligibility'), () => {
    identity('V5-03:327');
    sourceContains(DECISION_ACCEPT_ENTRY, 'export function decideAcceptance', 'ACCEPT_RECEIPT_VERSION', 'saved-preference', 'uncalibrated');
    sourceContains(SRC_ACCEPT_ENTRY, 'decision-accept.mjs', 'export * from');
    const policy = { enabled: true, threshold: 0.8, equivalenceMargin: 0.05, preferences: { [ACCEPT_KEY]: 'mutation' } };
    const base = { decisionKey: ACCEPT_KEY, deterministicValue: 'informational', candidates: ['informational', 'mutation', 'review'], policy };
    const mkResult = (answer) => ({
      status: 'accepted', contractVersion: DECISION_CONTRACT_VERSION, observedModel: 'gpt-6-luna',
      answers: [{ decisionKey: ACCEPT_KEY, ...answer }],
    });
    // record 1 — source: the saved owner preference settles a genuine tie
    const saved = decideAcceptance({ ...base, result: mkResult({ validationStatus: 'valid', value: 'mutation', confidence: 0.5, probabilities: { mutation: 0.5, review: 0.5 } }) });
    expect(saved.applied).toBe(true);
    expect(saved.value).toBe('mutation');
    expect(saved.reason).toBe('saved-preference');
    expect(saved.receipt.eligibility).toEqual({ source: 'saved-preference', tiedOptions: ['mutation', 'review'], margin: 0.05, guard: 'none' });
    expect(saved.receipt.confidence).toBe(0.5);
    // record 2 — source: the calibrated model answer clears the threshold (caller guard passed)
    const model = decideAcceptance({ ...base, guard: (v) => v === 'mutation', result: mkResult({ validationStatus: 'valid', value: 'mutation', confidence: 0.92, probabilities: { mutation: 0.92 } }) });
    expect(model.applied).toBe(true);
    expect(model.value).toBe('mutation');
    expect(model.reason).toBeNull();
    expect(model.receipt.eligibility).toEqual({ source: 'model', inCandidates: true, confidenceAtLeast: 0.8, guard: 'passed' });
    expect(model.receipt.confidence).toBe(0.92);
    // record 3 — source: an uncalibrated distribution never crosses the threshold; the stated
    // probability is still recorded as the shadow evidence for held-out calibration
    const uncal = decideAcceptance({ ...base, result: mkResult({ validationStatus: 'valid', value: 'mutation', calibration: 'uncalibrated', probabilities: { mutation: 0.97 } }) });
    expect(uncal.applied).toBe(false);
    expect(uncal.reason).toBe('uncalibrated');
    expect(uncal.receipt.confidence, 'the stated probability is the recorded shadow evidence').toBe(0.97);
    expect(uncal.receipt.appliedValue).toBe('informational');
    // every record: the revision, the caller key, and the proof fields are present and exact
    for (const [label, o] of [['saved', saved], ['model', model], ['uncalibrated', uncal]]) {
      expect(o.receipt.receiptVersion, label).toBe(ACCEPT_RECEIPT_VERSION);
      expect(o.receipt.contractVersion, label).toBe(DECISION_CONTRACT_VERSION);
      expect(o.receipt.decisionKey, label).toBe(ACCEPT_KEY);
      expect(o.receipt.threshold, label).toBe(0.8);
      expect(o.receipt.observedModel, label).toBe('gpt-6-luna');
      expect(o.receipt.previousValue, label).toBe('informational');
    }
  }, 30_000);

  it(rowTitle('V5-03:330', 'receipt, actual result, and requested scope reconciled before finalizing: an applied receipt matches the mutated intent, a high-risk guard keeps the deterministic route in place with the receipt naming it, and a controller lease that changed between launch and apply fences the cached answer out and records the refusal'), async () => {
    identity('V5-03:330');
    sourceContains(DECISION_ACCEPT_ROUTE_ENTRY, 'controllerChanged', 'logControllerRefusal', 'reason=controller-changed');
    const root = tmp('b38-l3-330-');
    const config = enabledConfig();
    const PROMPT_A = 'b38 lane3 prompt A — the applied reconciliation';
    const PROMPT_B = 'b38 lane3 prompt B — the fenced reconciliation';
    // 1) applied: the receipt, the actual route, and the recorded scope all agree
    writeAcceptCachedResult(root, PROMPT_A, {
      status: 'accepted', contractVersion: DECISION_CONTRACT_VERSION, observedModel: 'gpt-6-luna',
      answers: [{ decisionKey: ACCEPT_KEY, validationStatus: 'valid', value: 'mutation', confidence: 0.92, probabilities: { mutation: 0.92 } }],
    });
    const routeA = { intent: { kind: 'informational' }, riskFloor: { floor: 'low' } };
    const applied = applyRouteDecisionAccept({ rootDir: root, config, routeSummary: routeA, promptText: PROMPT_A });
    expect(applied.receipt.applied).toBe(true);
    expect(routeA.intent.kind).toBe(applied.receipt.appliedValue);
    expect(routeA.decisionPlane.accept).toBe(applied.receipt);
    await applied.logged;
    expect(fs.readFileSync(path.join(root, '.ukit', 'storage', 'decisions.tsv'), 'utf8')).toContain('route-applied');
    // 2) guard: a high-risk route never relaxes to informational — the receipt names the refusal
    const routeHigh = { intent: { kind: 'informational' }, riskFloor: { floor: 'high-risk' } };
    const guarded = applyRouteDecisionAccept({
      rootDir: root, config, routeSummary: routeHigh, promptText: '',
      cachedResult: {
        status: 'accepted', contractVersion: DECISION_CONTRACT_VERSION, observedModel: 'gpt-6-luna',
        answers: [{ decisionKey: ACCEPT_KEY, validationStatus: 'valid', value: 'informational', confidence: 0.9, probabilities: { informational: 0.9 } }],
      },
    });
    expect(guarded.receipt.reason).toBe('guard-blocked');
    expect(guarded.applied).toBe(false);
    expect(routeHigh.intent.kind).toBe('informational');
    expect(guarded.receipt.appliedValue).toBe(guarded.receipt.previousValue);
    expect(guarded.receipt.appliedValue).toBe('informational');
    await guarded.logged; // no applied receipt and no choice offered -> no row
    // 3) fence: the cached answer was bound to a controller lease that no longer holds — refused
    writeAcceptCachedResult(root, PROMPT_B, {
      status: 'accepted', contractVersion: DECISION_CONTRACT_VERSION, observedModel: 'gpt-6-luna',
      answers: [{ decisionKey: ACCEPT_KEY, validationStatus: 'valid', value: 'mutation', confidence: 0.92, probabilities: { mutation: 0.92 } }],
    }, { missionId: 'M-1', owner: 'hook-h1', generation: 2 });
    const entryB = cacheEntryOf(root, PROMPT_B);
    expect(entryB.answers, 'the requested scope is exactly the route intent answer').toHaveLength(1);
    expect(entryB.answers[0].decisionKey).toBe(ACCEPT_KEY);
    expect(entryB.controller).toEqual({ missionId: 'M-1', owner: 'hook-h1', generation: 2 });
    const routeB = { intent: { kind: 'informational' }, riskFloor: { floor: 'low' } };
    const fenced = applyRouteDecisionAccept({ rootDir: root, config, routeSummary: routeB, promptText: PROMPT_B });
    expect(fenced.reason).toBe('controller-changed');
    expect(fenced.receipt.reason).toBe('controller-changed');
    expect(fenced.applied).toBe(false);
    expect(routeB.intent.kind).toBe('informational');
    expect(Object.getOwnPropertyDescriptor(fenced, 'logged').enumerable).toBe(false);
    await fenced.logged;
    const tsvAfter = fs.readFileSync(path.join(root, '.ukit', 'storage', 'decisions.tsv'), 'utf8');
    expect(tsvAfter).toContain('route-fallback');
    expect(tsvAfter).toContain('accept-refused');
    expect(tsvAfter).toContain('fallback=controller-changed');
    expect(tsvAfter).toContain('reason=controller-changed');
  }, 30_000);

  it(rowTitle('V5-03:332', 'real case selection and result scope inspected before calling intake and Playbook verified: the accept policy resolves stage-gated with explicit opt-in only, every fallback case selects the deterministic value with a typed reason from the frozen fallback list, and the one applied case names its eligibility source'), () => {
    identity('V5-03:332');
    sourceContains(DECISION_ACCEPT_ENTRY, 'export function resolveAcceptPolicy', 'ACCEPT_FALLBACK_REASONS', 'export function decideAcceptance');
    // policy resolution matrix: stage-gated, plane-gated, explicit accept opt-in, typed overrides
    expect(resolveAcceptPolicy(null, 'default').enabled).toBe(false);
    expect(resolveAcceptPolicy({}, 'shadow').enabled).toBe(false);
    expect(resolveAcceptPolicy({ decisionPlane: { enabled: false, accept: { enabled: true } } }, 'default').enabled).toBe(false);
    expect(resolveAcceptPolicy({ decisionPlane: { accept: { enabled: true } } }, 'default').enabled).toBe(true);
    expect(resolveAcceptPolicy({ decisionPlane: { accept: { enabled: true } } }, 'default')).toMatchObject({ threshold: 0.8, equivalenceMargin: 0.05 });
    expect(resolveAcceptPolicy({ decisionPlane: { accept: { enabled: true, confidenceThreshold: 0.7, equivalenceMargin: 0.1 } } }, 'default')).toMatchObject({ threshold: 0.7, equivalenceMargin: 0.1 });
    expect(resolveAcceptPolicy({ decisionPlane: { accept: { enabled: true, preferences: { [ACCEPT_KEY]: 'mutation' } } } }, 'default').preferences[ACCEPT_KEY]).toBe('mutation');
    expect(resolveAcceptPolicy(null, 'default').keys).toContain(ACCEPT_KEY);
    // case selection over the real ladder: every fallback keeps the deterministic value with a typed reason
    const candidates = ['informational', 'mutation', 'review'];
    const run = (answer, overrides = {}) => decideAcceptance({
      decisionKey: ACCEPT_KEY,
      deterministicValue: 'informational',
      candidates,
      result: {
        status: 'accepted', contractVersion: DECISION_CONTRACT_VERSION, observedModel: 'gpt-6-luna',
        answers: [{ decisionKey: ACCEPT_KEY, ...answer }],
      },
      policy: { enabled: true, threshold: 0.8, equivalenceMargin: 0.05 },
      ...overrides,
    });
    const noResult = (status) => ({ result: { status, contractVersion: DECISION_CONTRACT_VERSION, observedModel: 'gpt-6-luna', answers: [] } });
    const table = [
      ['accept-disabled', 'informational', run({ validationStatus: 'valid', value: 'mutation', confidence: 0.9 }, { policy: { enabled: false, threshold: 0.8 } })],
      ['no-baseline', null, run({ validationStatus: 'valid', value: 'mutation', confidence: 0.9 }, { deterministicValue: null })],
      ['unavailable', 'informational', run({}, noResult('timeout'))],
      ['not-accepted', 'informational', run({}, noResult('abstained'))],
      ['no-answer', 'informational', run({}, { result: { status: 'accepted', contractVersion: DECISION_CONTRACT_VERSION, answers: [] } })],
      ['invalid-answer', 'informational', run({ validationStatus: 'invalid', value: 'mutation', confidence: 0.9 })],
      ['off-candidate', 'informational', run({ validationStatus: 'valid', value: 'delivery', confidence: 0.9 })],
      ['off-candidate', 'informational', run({ validationStatus: 'valid', value: 'mutation', confidence: 0.9 }, { excluded: ['mutation'] })],
      ['uncalibrated', 'informational', run({ validationStatus: 'valid', value: 'mutation', calibration: 'uncalibrated', probabilities: { mutation: 0.97 } })],
      ['no-confidence', 'informational', run({ validationStatus: 'valid', value: 'mutation' })],
      ['low-confidence', 'informational', run({ validationStatus: 'valid', value: 'mutation', confidence: 0.6 })],
      ['guard-blocked', 'informational', run({ validationStatus: 'valid', value: 'mutation', confidence: 0.9 }, { guard: () => false })],
    ];
    for (const [reason, expectedValue, outcome] of table) {
      expect(outcome.applied, reason).toBe(false);
      expect(outcome.reason, reason).toBe(reason);
      expect(outcome.value, reason).toBe(expectedValue);
      expect(ACCEPT_FALLBACK_REASONS, reason).toContain(reason);
      expect(outcome.receipt.appliedValue, reason).toBe(expectedValue);
      expect(outcome.receipt.decisionKey, reason).toBe(ACCEPT_KEY);
      expect(outcome.receipt.contractVersion, reason).toBe(DECISION_CONTRACT_VERSION);
    }
    // the applied case names its eligibility (real selection, real scope)
    const applied = run({ validationStatus: 'valid', value: 'mutation', confidence: 0.92 });
    expect(applied.applied).toBe(true);
    expect(applied.value).toBe('mutation');
    expect(applied.reason).toBeNull();
    expect(applied.receipt.eligibility).toEqual({ source: 'model', inCandidates: true, confidenceAtLeast: 0.8, guard: 'none' });
    expect(applied.receipt.appliedValue).toBe('mutation');
    expect(applied.receipt.confidence).toBe(0.92);
  }, 30_000);
});
