// @test-size medium — honest resource profile: 11 row drives over the real decision plane
// (src/decision/{client,preflight,shadow,statePacket,registry,runtimeDecide}.js, the decision
// CLI, the shipped lease runtime, and ONE installed-hook journey through the shipped
// skill-router.sh in a disposable root). Integration-shaped: every surface is driven in-process
// inside disposable temp roots/homes; the single child-process spawn is one-shot per case
// (row 424, never in a loop); the gateway is faked in-process; no network, no sleeps, no
// un-restored process.env mutation.
//
// Batch 39 lane 4 (pool-plan §"Lane 4 — V5-03 Auto Decision recorded evidence artifacts",
// part d/2: rows 333…424). Companion file: lane4-decision-v503-c.test.js (rows 004…309).
// This file carries 11 it() cases because the enforced lane refs name exactly these 11 rows
// byte-exactly under the lane-4 file family (lane4-*.test.js); the declared integration size
// budgets 20 cases/file, so the single-file split stays within the declared budget while the
// refs stay byte-exact. Every title is
// built through the lane helper SENTENCES table: `[V5-03:NNN] <master sentence> — <drive>`;
// the identity bar (sha16(sentence) === ledger textSha, flip-safe gap tie) is asserted in-test
// via expectRowIdentity.
import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { decideAcceptance } from '../../../template_project/.claude/ukit/index/decision-accept.mjs';
import {
  ACCEPT_KEY, applyRouteDecisionAccept, writeAcceptCachedResult,
} from '../../../template_project/.claude/ukit/index/decision-accept-route.mjs';
import { classifyLanguage, DECISION_CONTRACT_VERSION, resolveCheckpoint } from '../../../template_project/.claude/ukit/index/unic-decision.mjs';
import { createDecisionClient } from '../../../src/decision/client.js';
import { createDecisionRegistry, DECISION_REGISTRY, validateEntry } from '../../../src/decision/registry.js';
import { createRuntimeDecider, RUNTIME_DECISIONS } from '../../../src/decision/runtimeDecide.js';
import {
  PREFLIGHT_DECISION_KEYS, applyPreflight, buildFallbackPreflight, buildPreflightBatch, validatePreflightAnswers,
} from '../../../src/decision/preflight.js';
import { runShadowDecisions } from '../../../src/decision/shadow.js';
import { buildStatePacket, redactStatePacket } from '../../../src/decision/statePacket.js';
import { runDecision } from '../../../src/cli/commands/decision.js';
import { createLease, invalidateLease, LEASE_INVALIDATION_CODES } from '../../../template_project/.claude/ukit/runtime/decision-lease.mjs';
import {
  WS, DECISION_ACCEPT_ENTRY, DECISION_ACCEPT_ROUTE_ENTRY, DECISION_CLI_ENTRY, SKILL_ROUTER_HOOK,
  SRC_PREFLIGHT_ENTRY, SRC_REGISTRY_ENTRY, SRC_RUNTIME_DECIDE_ENTRY, SRC_SHADOW_ENTRY,
  SRC_STATE_PACKET_ENTRY, expectEntryPoints, expectRowIdentity, makeTmpTracker, mkTransport,
  pathOf, persistRecord, sourceContains, title,
} from './helpers-lane4.js';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);

const identity = (id) => expectRowIdentity(expect, id, expect.getState().currentTestName);

const enabledConfig = () => ({
  decisionPlane: { enabled: true, stage: 'default', accept: { enabled: true, confidenceThreshold: 0.8 } },
});

const shadowRoute = () => ({
  intent: { kind: 'informational' },
  execution: { mode: 'inline', rigor: 'R2', phase: 'explore' },
  capabilityPolicy: { required: [] },
  riskFloor: { floor: 'low' },
});

const shadowHost = (fp) => ({
  lanes: ['inline', 'subagent'],
  modelRoles: ['default'],
  modelEfforts: { default: ['medium', 'high'] },
  fingerprint: fp,
});

describe('b39 lane 4 (d/2) — auto-decision recorded evidence artifacts (V5-03)', () => {
  it(title('333', 'baseline-match record: the classifier and checkpoint resolution match the recorded baseline for every language class, and the wire guidance equals the frozen registry description'), async () => {
    identity('333');
    sourceContains(SRC_REGISTRY_ENTRY, 'export function createDecisionRegistry', 'export const DECISION_REGISTRY');
    const row = identity('333');
    const root = tmp('b39-l4-333-');
    const inputs = {
      english: { text: 'Fix this writeFileAtomic EACCES bug in the export path', expectedClass: 'english' },
      multilingual: { text: 'Sửa lỗi EACCES khi ghi file trong luồng xuất', expectedClass: 'multilingual' },
      unknown: { text: '12345 !!! ???', expectedClass: 'unknown' },
    };
    const record = {
      requirementId: `${WS}:333`,
      textSha: row.textSha,
      baselineCheckpoint: 'unic-decision',
      rows: {},
    };
    for (const [label, { text, expectedClass }] of Object.entries(inputs)) {
      const cls = classifyLanguage(text);
      expect(cls, `${label} classification`).toBe(expectedClass);
      const cp = resolveCheckpoint(cls, {});
      expect(cp, `${label} checkpoint`).toBe('unic-decision');
      record.rows[label] = { classification: cls, checkpoint: cp, matchedBaseline: cls === expectedClass && cp === 'unic-decision' };
    }
    // the checkpoint map is overridable by config, but the shipped baseline is the single checkpoint
    expect(resolveCheckpoint('english', { decisionPlane: { checkpoints: { english: 'cp-custom' } } })).toBe('cp-custom');
    // applicable guidance matched to its baseline: the wire instruction the caller depends on is
    // exactly the frozen registry description for the accept question
    const reg = createDecisionRegistry([...DECISION_REGISTRY]);
    const { buildAcceptBatch } = await import('../../../template_project/.claude/ukit/index/decision-accept-route.mjs');
    const batch = buildAcceptBatch({
      routeSummary: { intent: { kind: 'informational' }, executionMode: 'inline', riskFloor: { floor: 'low' } },
      routingContext: { taskClass: 'trivial', intentMode: 'nl', targetFile: 'src/x.js' },
      deadlineMs: 4000,
    });
    expect(batch.questions[0].instruction).toBe(reg.getDecision(ACCEPT_KEY).description);
    expect(batch.questions[0].candidates).toEqual(['informational', 'mutation', 'investigation', 'review', 'delivery']);
    record.guidanceMatch = { instructionMatchesRegistry: true };
    const { reloaded } = persistRecord(root, 'v5-03-333-baseline-match.json', record);
    expect(Object.values(reloaded.rows).every((r) => r.matchedBaseline)).toBe(true);
  }, 30_000);

  it(title('335', 'corrective-change recheck record: the classification input changes, the invalidated english proof is replaced by a fresh multilingual run — new batch, new checkpoint, no reuse'), async () => {
    identity('335');
    sourceContains(SRC_STATE_PACKET_ENTRY, 'export function buildStatePacket');
    const row = identity('335');
    const root = tmp('b39-l4-335-');
    const calls = [];
    const transport = mkTransport(() => ({
      choices: [{
        message: {
          tool_calls: [{ function: { name: 'decide', arguments: JSON.stringify({ 'runtime.stall_action.v1': 'continue_observe' }) } }],
          finish_reason: 'stop',
        },
      }],
      model: 'gpt-6-luna',
    }), calls);
    const cfg = {
      decisionPlane: {
        enabled: true, stage: 'default', timeoutMs: 5000,
        checkpoints: { english: 'cp-en', default: 'cp-multi', unknownLanguage: 'cp-unk' },
        accept: { enabled: true, confidenceThreshold: 0.8 },
      },
    };
    const client = createDecisionClient({ config: cfg, transport, env: { UKIT_DECISION_API_KEY: 'k'.repeat(20) } });
    const ask = (batchId, reasonText) => client.requestBatch({
      batchId, boundary: 'runtime',
      statePacket: { stateVersion: 1, decisionKey: 'runtime.stall_action.v1', reason: reasonText, eventType: 'stall', nodeId: null, planInstanceId: null },
      questions: [{
        decisionKey: 'runtime.stall_action.v1', schemaVersion: 1, kind: 'choice',
        instruction: `A runtime operation reported a stalled observation (${reasonText}). Choose the next action.`,
        candidates: ['continue_observe', 'request_nudge', 'escalate'],
      }],
    });
    // run 1: the accepted proof over the english classification input
    const run1 = await ask('b39-l4-335-a', 'stall observed during english intake');
    expect(run1.status).toBe('accepted');
    expect(run1.checkpoint).toBe('cp-en');
    // the corrective change: the classification input itself now carries multilingual text
    const run2 = await ask('b39-l4-335-b', 'quan sát stall (sửa lỗi tiếng Việt trong luồng xuất)');
    expect(run2.status).toBe('accepted');
    expect(run2.checkpoint).toBe('cp-multi');
    expect(run2.batchId).not.toBe(run1.batchId);
    expect(calls, 'the recheck actually re-ran the chain').toHaveLength(2);
    const record = {
      requirementId: `${WS}:335`,
      textSha: row.textSha,
      correctiveChange: 'the classification input text changed from english to multilingual',
      invalidated: { checkpoint: run1.checkpoint, batchId: run1.batchId },
      fresh: { checkpoint: run2.checkpoint, batchId: run2.batchId },
      reusedInvalidatedResult: run1.batchId === run2.batchId,
    };
    expect(record.reusedInvalidatedResult).toBe(false);
    const { reloaded } = persistRecord(root, 'v5-03-335-recheck.json', record);
    expect(reloaded.fresh.checkpoint).toBe('cp-multi');
    expect(reloaded.invalidated.checkpoint).toBe('cp-en');
  }, 30_000);

  it(title('339', 'user-facing record: the decision --status diagnostic prints the resolution the workflow reads, and the applied route receipt lands readable in decisions.tsv'), async () => {
    identity('339');
    sourceContains(DECISION_CLI_ENTRY, 'function runDecision', 'gatewayDecision.json');
    sourceContains(DECISION_ACCEPT_ROUTE_ENTRY, 'export function applyRouteDecisionAccept');
    const row = identity('339');
    const root = tmp('b39-l4-339-');
    const home = tmp('b39-l4-339-home-');
    const record = { requirementId: `${WS}:339`, textSha: row.textSha };
    // surfaced diagnostic 1 — the decision CLI --status JSON the normal workflow reads
    const savedEnv = ['UKIT_DECISION_BASE_URL', 'UKIT_DECISION_API_KEY', 'UKIT_DECISION_SCHEME'].map((k) => [k, process.env[k]]);
    for (const [k] of savedEnv) delete process.env[k];
    try {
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
      expect(diag.baseUrl).toBe('https://openai.unicjsc.com');
      record.diagnostic = { baseUrl: diag.baseUrl, baseUrlSource: diag.baseUrlSource, scheme: diag.scheme, overrideFile: diag.overrideFile ?? null };
    } finally {
      for (const [k, v] of savedEnv) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
    // surfaced result 2 — the applied route decision is readable in the ledger the workflow reads
    const PROMPT = 'the b39 lane4 user-facing route decision for row 339';
    writeAcceptCachedResult(root, PROMPT, {
      status: 'accepted', contractVersion: DECISION_CONTRACT_VERSION, observedModel: 'gpt-6-luna',
      answers: [{ decisionKey: ACCEPT_KEY, validationStatus: 'valid', value: 'mutation', confidence: 0.92, probabilities: { mutation: 0.92 } }],
    });
    const routeSummary = { intent: { kind: 'informational' }, riskFloor: { floor: 'low' } };
    const outcome = applyRouteDecisionAccept({ rootDir: root, config: enabledConfig(), routeSummary, promptText: PROMPT });
    expect(outcome.applied).toBe(true);
    await outcome.logged;
    const tsv = fs.readFileSync(path.join(root, '.ukit', 'storage', 'decisions.tsv'), 'utf8');
    expect(tsv).toContain('route-applied');
    expect(tsv).toContain('accept-applied');
    expect(tsv).toContain('prev=informational');
    expect(tsv).toContain('new=mutation');
    expect(tsv).toContain('model=gpt-6-luna');
    record.applied = { appliedValue: outcome.receipt.appliedValue, surfaced: '.ukit/storage/decisions.tsv' };
    const { reloaded } = persistRecord(root, 'v5-03-339-user-facing.json', record);
    expect(reloaded.diagnostic.baseUrl).toBe('https://openai.unicjsc.com');
    expect(reloaded.applied.appliedValue).toBe('mutation');
  }, 30_000);

  it(title('355', 'scope-inspection record for lane and dependency selection: asked keys stay inside the preflight set, the lease choices are the frozen shipped set, an off-host lane is blocked, and the fallback bundle applies'), async () => {
    identity('355');
    sourceContains(SRC_PREFLIGHT_ENTRY, 'export function buildPreflightBatch', 'export function validatePreflightAnswers', 'export function applyPreflight');
    const row = identity('355');
    const root = tmp('b39-l4-355-');
    const hostCapabilities = shadowHost('fp-b39-355');
    const route = shadowRoute();
    const { batch, candidateMap } = buildPreflightBatch({ route, hostCapabilities, config: enabledConfig(), taskBoundary: 'preflight' });
    const asked = batch.questions.map((q) => q.decisionKey);
    expect(batch.boundary).toBe('preflight');
    for (const key of asked) expect(PREFLIGHT_DECISION_KEYS, `${key} inside the preflight set`).toContain(key);
    const record = {
      requirementId: `${WS}:355`,
      textSha: row.textSha,
      asked,
      dropped: PREFLIGHT_DECISION_KEYS.filter((k) => !asked.includes(k)),
      candidateMapKeys: Object.keys(candidateMap ?? {}),
      leaseChoices: (batch.questions.find((q) => q.decisionKey === 'preflight.lease.v1')?.candidates ?? []).map(String),
    };
    expect(record.leaseChoices, 'the lease choices the lane can depend on').toEqual(['1', '2', '5', '10']);
    // validation teeth: an answer outside the host-eligible lanes is blocked
    const blocked = validatePreflightAnswers(
      [{ decisionKey: 'preflight.execution-lane.v1', validationStatus: 'valid', value: 'not-a-host-lane' }],
      { hostCapabilities, batch },
    );
    expect(blocked.status).toBe('blocked');
    expect(blocked.errors.length, 'the off-host lane answer is refused with a named error').toBeGreaterThan(0);
    record.offHostLaneBlocked = { status: blocked.status, errors: blocked.errors };
    // the deterministic fallback bundle still applies, with its receipt
    const fallback = buildFallbackPreflight({ route, hostCapabilities, config: enabledConfig() });
    expect(fallback.status).toBe('fallback');
    const { preflight, receipt } = applyPreflight(fallback, { host: { apply: () => ({ acknowledged: true, contextFingerprint: 'cf-b39-355', evidenceRefs: ['ev-355'] }) } });
    expect(receipt.status).toBe('applied');
    expect(preflight.status).toBe('applied');
    record.fallback = { status: fallback.status, receiptStatus: receipt.status, confirmation: receipt.confirmation };
    expect(['native-context-captured', 'adapter-applied', 'fallback-applied']).toContain(receipt.confirmation);
    const { reloaded } = persistRecord(root, 'v5-03-355-lane-scope.json', record);
    expect(reloaded.asked.length).toBeGreaterThan(0);
    expect(reloaded.fallback.receiptStatus).toBe('applied');
  }, 30_000);

  it(title('368', 'expected shadow observation recorded before the run: the receipt shape is written down first, then the shadow run matches it and never applies'), async () => {
    identity('368');
    sourceContains(SRC_SHADOW_ENTRY, 'export async function runShadowDecisions', 'receiptVersion');
    const row = identity('368');
    const root = tmp('b39-l4-368-');
    const record = { requirementId: `${WS}:368`, textSha: row.textSha, sequence: [] };
    let seq = 0;
    // the expected observation is recorded FIRST — before the run produces anything to inspect
    const expected = {
      receiptVersion: 1,
      stage: 'shadow',
      checkpoint: 'unic-decision',
      decisionKeys: [...PREFLIGHT_DECISION_KEYS],
      probabilityBandsAll: 'unknown',
      agreementFields: ['agree', 'differ', 'noAnswer', 'differingKeys'],
      preflightNull: true,
    };
    record.sequence.push({ kind: 'expected-recorded', at: seq++ });
    record.expected = expected;
    // now the run
    const calls = [];
    const transport = mkTransport(() => ({
      choices: [{
        message: {
          tool_calls: [{ function: { name: 'decide', arguments: JSON.stringify({ 'preflight.execution-lane.v1': 'inline' }) } }],
          finish_reason: 'stop',
        },
      }],
      model: 'gpt-6-luna',
    }), calls);
    const out = await runShadowDecisions({
      route: shadowRoute(),
      config: { decisionPlane: { enabled: true, stage: 'shadow', timeoutMs: 5000, accept: { enabled: false } } },
      transport,
      hostCapabilities: shadowHost('fp-b39-368'),
      env: { UKIT_DECISION_API_KEY: 'k'.repeat(20) },
      homeDir: tmp('b39-l4-368-home-'),
      now: () => 1_700_000_000_000,
    });
    record.sequence.push({ kind: 'observed', at: seq++ });
    expect(out).not.toBeNull();
    const receipt = out.receipt;
    record.observed = {
      receiptVersion: receipt.receiptVersion, stage: receipt.stage, checkpoint: receipt.checkpoint,
      decisionKeys: receipt.decisionKeys, outcomeClass: receipt.outcomeClass, agreement: receipt.agreement,
      probabilityBandValues: [...new Set(Object.values(receipt.probabilityBands))],
    };
    // the recorded expectation came before the observed output
    expect(record.sequence[0].kind).toBe('expected-recorded');
    expect(record.sequence[0].at).toBeLessThan(record.sequence[1].at);
    // and the observation matches what was written down
    expect(receipt.receiptVersion).toBe(expected.receiptVersion);
    expect(receipt.stage).toBe(expected.stage);
    expect(receipt.checkpoint).toBe(expected.checkpoint);
    expect(receipt.decisionKeys).toEqual(expected.decisionKeys);
    for (const [k, v] of Object.entries(receipt.probabilityBands)) expect(v, k).toBe('unknown');
    expect(Object.keys(receipt.agreement)).toEqual(expected.agreementFields);
    expect(out.preflight, 'the shadow stage never applies').toBeNull();
    const { reloaded } = persistRecord(root, 'v5-03-368-expected-observation.json', record);
    expect(reloaded.sequence[0].at).toBeLessThan(reloaded.sequence[1].at);
  }, 30_000);

  it(title('374', 'inapplicable case recorded with its scope condition: the publish-gated auto-apply is refused, verification-depth stays advisory-off, and a blocked bundle is never applied'), async () => {
    identity('374');
    sourceContains(SRC_REGISTRY_ENTRY, 'is not allowed with a publish', 'export function validateEntry');
    sourceContains(SRC_PREFLIGHT_ENTRY, 'export function applyPreflight');
    const row = identity('374');
    const root = tmp('b39-l4-374-');
    const reg = createDecisionRegistry();
    const record = { requirementId: `${WS}:374`, textSha: row.textSha };
    // the genuinely inapplicable case: auto-applying a publish-gated release decision
    const clone = { ...reg.getDecision('route.intent-kind.v1'), decisionKey: 'verify.release-gate.v1', family: 'verify', hardConstraints: ['publish-gate'] };
    const errors = validateEntry(clone, 0, new Set());
    expect(errors.some((e) => e.includes("applyClass 'apply' is not allowed with a publish")), 'the publish-gated auto-apply is refused').toBe(true);
    record.inapplicable = {
      case: 'auto-applying a publish-gated release decision',
      refused: true,
      refusedBy: 'registry validateEntry apply+publish fence',
      error: errors.find((e) => e.includes('publish')) ?? null,
    };
    // its actual scope condition: the shipped verification-depth decision is advisory and off
    const depth = reg.getDecision('verify.depth.v1');
    expect(depth.applyClass).toBe('advisory');
    expect(depth.rolloutStage).toBe('off');
    record.scopeCondition = { decisionKey: 'verify.depth.v1', applyClass: depth.applyClass, rolloutStage: depth.rolloutStage };
    // and the apply path itself refuses a blocked bundle — the release gate is never bypassed
    const { receipt } = applyPreflight({ status: 'blocked', errors: ['below the high-risk floor'] });
    expect(receipt.status).toBe('rejected');
    expect(receipt.confirmation).toBeNull();
    record.applyGate = { blockedBundleReceipt: receipt.status };
    const { reloaded } = persistRecord(root, 'v5-03-374-inapplicable.json', record);
    expect(reloaded.inapplicable.refused).toBe(true);
    expect(reloaded.scopeCondition.applyClass).toBe('advisory');
  }, 30_000);

  it(title('378', 'scope-inspection record for verification and release decisions: exactly one apply-class decision in the shipped catalog, every verification and review entry advisory and off, the registry validates clean'), async () => {
    identity('378');
    sourceContains(SRC_REGISTRY_ENTRY, 'export function validateRegistry', 'export function listDecisions');
    const row = identity('378');
    const root = tmp('b39-l4-378-');
    const reg = createDecisionRegistry();
    const all = reg.listDecisions();
    const applyEntries = all.filter((d) => d.applyClass === 'apply');
    expect(applyEntries.map((d) => d.decisionKey), 'exactly one apply-class decision').toEqual(['route.intent-kind.v1']);
    const verifyFamily = all.filter((d) => d.family === 'verify');
    const reviewFamily = all.filter((d) => d.family === 'review');
    expect(verifyFamily.length, 'the verify family exists').toBeGreaterThan(0);
    expect(reviewFamily.length, 'the review family exists').toBeGreaterThan(0);
    const record = {
      requirementId: `${WS}:378`,
      textSha: row.textSha,
      applyEntries: applyEntries.map((d) => d.decisionKey),
      verify: verifyFamily.map((d) => `${d.decisionKey}|${d.applyClass}|${d.rolloutStage}`),
      review: reviewFamily.map((d) => `${d.decisionKey}|${d.applyClass}|${d.rolloutStage}`),
    };
    for (const d of [...verifyFamily, ...reviewFamily]) {
      expect(d.applyClass, `${d.decisionKey} advisory`).toBe('advisory');
      expect(d.rolloutStage, `${d.decisionKey} off`).toBe('off');
    }
    expect(reg.validateRegistry()).toEqual({ valid: true, errors: [] });
    // the one apply-class entry: its scope is the route intent at the default stage, owner preference
    const intent = reg.getDecision('route.intent-kind.v1');
    expect(intent).toMatchObject({ applyClass: 'apply', ownerPreference: true, rolloutStage: 'default' });
    record.applyEntryScope = { decisionKey: 'route.intent-kind.v1', applyClass: intent.applyClass, ownerPreference: intent.ownerPreference, rolloutStage: intent.rolloutStage };
    record.registryValid = reg.validateRegistry().valid;
    const { reloaded } = persistRecord(root, 'v5-03-378-verify-scope.json', record);
    expect(reloaded.registryValid).toBe(true);
    expect(reloaded.applyEntries).toEqual(['route.intent-kind.v1']);
  }, 30_000);

  it(title('391', 'expected prompt and permission observations recorded before the run: blocked-sensitive for the secret-shaped packet, ok for the clean packet, unknown fields dropped — then observed and matched'), async () => {
    identity('391');
    sourceContains(SRC_STATE_PACKET_ENTRY, 'export function redactStatePacket', 'export function buildStatePacket');
    const row = identity('391');
    const root = tmp('b39-l4-391-');
    const record = { requirementId: `${WS}:391`, textSha: row.textSha, sequence: [] };
    let seq = 0;
    // the expected observations are recorded FIRST — before any gate is run
    const fakeSecret = ['sk', 'live', 'A'.repeat(32)].join('-'); // assembled at runtime; never a literal in this file
    const expected = {
      secretPacketStatus: 'blocked-sensitive',
      secretLabelsPresent: true,
      cleanPacketStatus: 'ok',
      unknownFieldDropped: true,
    };
    record.sequence.push({ kind: 'expected-recorded', at: seq++ });
    record.expected = expected;
    // now run the prompt and permission gates
    const secretRed = redactStatePacket({ stateVersion: 1, taskClass: 'trivial', note: `export path token ${fakeSecret}` }, { config: enabledConfig() });
    const cleanRed = redactStatePacket({ stateVersion: 1, taskClass: 'trivial', note: 'plain english stall note' }, { config: enabledConfig() });
    const built = buildStatePacket({ stateVersion: 1, taskClass: 'trivial', note: 'keep', notAnAllowedField: 'drop me' });
    record.sequence.push({ kind: 'observed', at: seq++ });
    record.observed = {
      secretPacketStatus: secretRed.status,
      secretLabels: secretRed.labels ?? [],
      cleanPacketStatus: cleanRed.status,
      unknownFieldKept: 'notAnAllowedField' in built,
    };
    // the recorded expectation came before the observed output, and every observation matches it
    expect(record.sequence[0].at).toBeLessThan(record.sequence[1].at);
    expect(secretRed.status).toBe(expected.secretPacketStatus);
    expect(Array.isArray(secretRed.labels)).toBe(true);
    expect(secretRed.labels.length, 'the blocked packet names what it refused').toBeGreaterThan(0);
    expect(cleanRed.status).toBe(expected.cleanPacketStatus);
    expect('notAnAllowedField' in built).toBe(false);
    const { reloaded } = persistRecord(root, 'v5-03-391-prompt-permission.json', record);
    expect(reloaded.observed.secretPacketStatus).toBe('blocked-sensitive');
    expect(reloaded.observed.unknownFieldKept).toBe(false);
  }, 30_000);

  it(title('395', 'link record: automatic, saved-preference, and deterministic authority stay distinct sources, the proofs are named, and the uncalibrated-confidence dependency is retained on the record'), async () => {
    identity('395');
    sourceContains(DECISION_ACCEPT_ENTRY, 'export function decideAcceptance', 'saved-preference', 'uncalibrated');
    const row = identity('395');
    const root = tmp('b39-l4-395-');
    const candidates = ['informational', 'mutation', 'review'];
    const policy = { enabled: true, threshold: 0.8, equivalenceMargin: 0.05 };
    const mkResult = (answer) => ({
      status: 'accepted', contractVersion: DECISION_CONTRACT_VERSION, observedModel: 'gpt-6-luna',
      answers: [{ decisionKey: ACCEPT_KEY, ...answer }],
    });
    const run = (result, overrides = {}) => decideAcceptance({
      decisionKey: ACCEPT_KEY, deterministicValue: 'informational', candidates, result, policy, ...overrides,
    });
    // source 1 — the automatic model choice applies on its own evidence
    const automatic = run(mkResult({ validationStatus: 'valid', value: 'mutation', confidence: 0.92, probabilities: { mutation: 0.92 } }));
    expect(automatic.applied).toBe(true);
    expect(automatic.receipt.eligibility.source).toBe('model');
    // source 2 — the brief preference selection settles the tie the automatic ladder cannot
    const preference = run(mkResult({ validationStatus: 'valid', value: 'mutation', confidence: 0.5, probabilities: { mutation: 0.5, review: 0.5 } }), { policy: { ...policy, preferences: { [ACCEPT_KEY]: 'mutation' } } });
    expect(preference.applied).toBe(true);
    expect(preference.reason).toBe('saved-preference');
    expect(preference.receipt.eligibility.source).toBe('saved-preference');
    // source 3 — the actual authority: no applicable model evidence, the deterministic value stands
    const authority = run({ status: 'timeout', contractVersion: DECISION_CONTRACT_VERSION, observedModel: 'gpt-6-luna', answers: [] });
    expect(authority.applied).toBe(false);
    expect(authority.reason).toBe('unavailable');
    expect(authority.value).toBe('informational');
    // the retained dependency: an uncalibrated stated probability is shadow evidence only
    const uncal = run(mkResult({ validationStatus: 'valid', value: 'mutation', calibration: 'uncalibrated', probabilities: { mutation: 0.97 } }));
    expect(uncal.applied).toBe(false);
    expect(uncal.reason).toBe('uncalibrated');
    // the link record: exact requirement id, the named proofs, and the genuine remaining dependency
    const link = {
      requirementId: `${WS}:395`,
      textSha: row.textSha,
      distinctSources: {
        automatic: automatic.receipt.eligibility.source,
        preference: preference.receipt.eligibility.source,
        authority: 'deterministic-route',
      },
      proofs: {
        automaticApplied: automatic.applied === true && automatic.reason === null,
        preferenceReason: preference.reason === 'saved-preference',
        authorityDeterministic: authority.applied === false && authority.value === 'informational',
      },
      remainingDependency: 'uncalibrated confidence distributions stay shadow evidence (held-out calibration) before automatic choices may apply',
    };
    expect(link.requirementId).toBe(`${WS}:395`);
    expect(link.distinctSources).toEqual({ automatic: 'model', preference: 'saved-preference', authority: 'deterministic-route' });
    expect(Object.values(link.proofs).every(Boolean)).toBe(true);
    expect(link.remainingDependency).toContain('calibration');
    const { reloaded } = persistRecord(root, 'v5-03-395-link.json', link);
    expect(reloaded.requirementId).toBe(`${WS}:395`);
    expect(reloaded.textSha).toBe(row.textSha);
  }, 30_000);

  it(title('420', 'inapplicable cases recorded with scope conditions: the unregistered key is outside the frozen fallback table and the unknown invalidation code is refused, then recovery proceeds on a registered key'), async () => {
    identity('420');
    sourceContains(SRC_RUNTIME_DECIDE_ENTRY, 'const FALLBACK_ACTIONS = Object.freeze');
    const row = identity('420');
    const root = tmp('b39-l4-420-');
    const record = { requirementId: `${WS}:420`, textSha: row.textSha, inapplicable: [] };
    // genuinely inapplicable case 1: an unregistered runtime key is outside the frozen fallback table
    expect(RUNTIME_DECISIONS.some((d) => d.decisionKey === 'runtime.unknown.v9')).toBe(false);
    const scripted = [];
    const client = { async requestBatch() { const r = scripted.shift(); if (r instanceof Error) throw r; return r; } };
    const decider = createRuntimeDecider({ client, confidenceFloor: 0.8 });
    expect(await decider.decide({ action: 'model_decision', decisionKey: 'runtime.unknown.v9' })).toEqual({ decidedBy: 'fallback', code: 'invalid', action: 'escalate' });
    record.inapplicable.push({
      case: 'a decision key outside the frozen runtime fallback table',
      scopeCondition: 'key absent from RUNTIME_DECISIONS',
      outcome: { decidedBy: 'fallback', code: 'invalid', action: 'escalate' },
    });
    // genuinely inapplicable case 2: recovery invalidation only accepts the spec codes
    expect(() => invalidateLease(createLease(1, 'generation'), 'made-up-code')).toThrow(/unknown lease invalidation code/);
    expect(LEASE_INVALIDATION_CODES).toEqual(['new-input', 'tool-failure', 'model-change', 'lane-change', 'manual-override', 'risk-floor-change', 'contradictory-evidence', 'source-revision', 'config-revision', 'phase-boundary']);
    record.inapplicable.push({
      case: 'an invalidation code outside the lease spec',
      scopeCondition: 'code absent from LEASE_INVALIDATION_CODES',
      outcome: 'refused with unknown lease invalidation code',
    });
    // recovery: after the refused advice, the registered key recovers on the next scripted answer
    scripted.push({
      status: 'accepted', contractVersion: DECISION_CONTRACT_VERSION, checkpoint: 'unic-decision',
      batchId: 'b39-l4-420-acc', requestFingerprint: 'fp-b39-420', latencyClass: 'fast', circuitState: 'closed', finishReason: 'stop',
      answers: [{ decisionKey: 'runtime.safe_retry.v1', validationStatus: 'valid', value: 'retry', confidence: 0.92, probabilities: { retry: 0.92 }, calibration: 'calibrated', kind: 'choice' }],
    });
    const recovered = await decider.decide({ action: 'model_decision', decisionKey: 'runtime.safe_retry.v1', batchId: 'b39-l4-420', reason: 'retry recovery', event: { eventType: 'stall' } });
    expect(recovered).toMatchObject({ decidedBy: 'model', action: 'retry', decisionKey: 'runtime.safe_retry.v1' });
    record.recovery = { decidedBy: recovered.decidedBy, action: recovered.action, decisionKey: recovered.decisionKey };
    const { reloaded } = persistRecord(root, 'v5-03-420-inapplicable.json', record);
    expect(reloaded.inapplicable).toHaveLength(2);
    expect(reloaded.recovery.action).toBe('retry');
  }, 30_000);

  it(title('424', 'one installed journey record: intake persists the routed state, Playbook, routing, and tests are read from it, and recovery rewrites it through the same installed path'), async () => {
    identity('424');
    expectEntryPoints();
    const row = identity('424');
    const root = tmp('b39-l4-424-installed-');
    // the installed copy: the shipped skills + ukit runtime into a disposable project root
    fs.cpSync(pathOf('template_project/.claude/skills'), path.join(root, '.claude', 'skills'), { recursive: true });
    fs.cpSync(pathOf('template_project/.claude/ukit'), path.join(root, '.claude', 'ukit'), { recursive: true });
    fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'b39-l4-424-installed', version: '0.0.0' })}\n`);
    const PROMPT = 'Fix this writeFileAtomic EACCES bug in the export path';
    const hook = pathOf(SKILL_ROUTER_HOOK);
    const stateFile = path.join(root, '.claude', 'ukit', 'skill-router-state.json');
    // the user home the install seeded: the shipped playbooks land in ~/.ukit/playbooks
    // (an installed journey always has the seeded playbook set — never the real user home)
    const home = tmp('b39-l4-424-home-');
    fs.cpSync(pathOf('template_user/playbooks'), path.join(home, '.ukit', 'playbooks'), { recursive: true });
    const runHook = () => execFileSync(hook, [], {
      cwd: root,
      env: { ...process.env, CLAUDE_PROJECT_DIR: root, HOME: home },
      input: JSON.stringify({ prompt: PROMPT }),
      timeout: 20000,
    });
    // leg 1 — intake → Playbook → routing → tests, all read from the persisted routed state
    runHook();
    const s1 = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    const rs1 = s1.routeSummary ?? {};
    const journey = {
      requirementId: `${WS}:424`,
      textSha: row.textSha,
      installedCopy: { skills: 'template_project/.claude/skills → .claude/skills', ukit: 'template_project/.claude/ukit → .claude/ukit' },
      intake: { prompt: PROMPT, statePersisted: fs.existsSync(stateFile), requestKey: s1.requestKey ?? null, taskInstanceId: s1.taskInstanceId ?? null, engine: s1.engine ?? null },
      playbook: { playbookId: rs1.playbookId ?? null, workGroup: rs1.workGroup ?? null },
      routing: {
        executionMode: rs1.executionMode ?? null,
        lane: rs1.executionContract?.routing?.lane ?? null,
        skills: rs1.executionContract?.routing?.skills ?? null,
        tier: rs1.tierLane?.tier ?? null,
        policyMode: rs1.policyMode ?? null,
      },
      tests: {
        verificationPolicy: rs1.executionContract?.verificationPolicy ?? null,
        completionEvidence: rs1.executionContract?.completionEvidence ?? null,
        claimAllowed: rs1.completionState?.claimAllowed ?? null,
        nextAction: rs1.nextActionType ?? null,
      },
    };
    expect(journey.intake.statePersisted, 'intake persisted the routed state').toBe(true);
    expect(journey.playbook.playbookId, 'the Playbook leg resolved the bug-fix playbook').toBe('bug-fix');
    expect(journey.routing.lane, 'the routing leg selected the find-cause lane').toBe('find-cause');
    expect(journey.routing.skills, 'the routing leg attached the debugging skill').toContain('debugging-toolkit');
    expect(journey.routing.tier, 'the tier lane resolved to code').toBe('code');
    expect(journey.tests.verificationPolicy).toContain('root-cause');
    expect(journey.tests.completionEvidence).toContain('write-evidence');
    expect(journey.tests.completionEvidence).toContain('verification-evidence');
    expect(journey.tests.claimAllowed, 'tests gate completion on evidence').toBe(false);
    expect(journey.tests.nextAction).toBe('pull-indexed-context');
    // leg 2 — recovery: wipe the routed state and re-run; the same installed path rewrites it
    for (const f of ['skill-router-state.json', 'route-cache.json']) fs.rmSync(path.join(root, '.claude', 'ukit', f), { force: true });
    expect(fs.existsSync(stateFile)).toBe(false);
    runHook();
    const s2 = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    const rs2 = s2.routeSummary ?? {};
    journey.recovery = {
      stateRewritten: fs.existsSync(stateFile),
      playbookId: rs2.playbookId ?? null,
      lane: rs2.executionContract?.routing?.lane ?? null,
    };
    expect(journey.recovery.stateRewritten, 'recovery rewrote the routed state through the installed path').toBe(true);
    expect(journey.recovery.playbookId).toBe('bug-fix');
    expect(journey.recovery.lane).toBe('find-cause');
    persistRecord(root, 'v5-03-424-journey.json', journey);
  }, 60_000);
});
