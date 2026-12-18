// @test-size medium
// V5-03 batch 5: decision request scope, reuse of unchanged findings, ready condition, evidence producer.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decideAcceptance, resolveAcceptPolicy } from '../../template_project/.claude/ukit/index/decision-accept.mjs';
import {
  ACCEPT_KEY, applyRouteDecisionAccept, buildAcceptBatch, hasAcceptCachedResult, writeAcceptCachedResult,
} from '../../template_project/.claude/ukit/index/decision-accept-route.mjs';
import { ROUTE_SHADOW_QUESTIONS } from '../../template_project/.claude/ukit/index/route-resolver.mjs';
import { DECISION_REGISTRY } from '../../src/decision/registry.js';

const CANDS = ['informational', 'mutation', 'investigation', 'review', 'delivery'];
const CFG = (plane = {}, accept = {}) => ({ decisionPlane: { enabled: true, stage: 'default', accept: { enabled: true, ...accept }, ...plane } });
const ans = (value, confidence = 0.95) => ({ status: 'accepted', contractVersion: 'c1', observedModel: 'stub-model', answers: [{ decisionKey: ACCEPT_KEY, value, confidence, validationStatus: 'valid' }] });
let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-w142-seam-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });
const tsv = () => { try { return fs.readFileSync(path.join(root, '.ukit', 'storage', 'decisions.tsv'), 'utf8'); } catch { return ''; } };
const route = (floor = 'normal') => ({ intent: { kind: 'mutation' }, riskFloor: { floor } });
const apply = async (promptText, config = CFG(), rs = route()) => {
  const outcome = applyRouteDecisionAccept({ rootDir: root, config, routeSummary: rs, promptText });
  await outcome?.logged;
  return { rs, outcome };
};

describe('V5-03 scoped decision request and the actual available options', () => {
  const rs = { intent: { kind: 'mutation' }, executionMode: 'build', riskFloor: { codes: ['auth'] } };
  const ctx = { taskClass: 'feature', intentMode: 'implement', targetFile: 'src/secret-plan.js', promptText: 'PRIVATE-PROMPT-TEXT' };

  // V5-03 #81
  it('the request asks exactly one question, for the registered key, with the actual candidate list', () => {
    const batch = buildAcceptBatch({ routeSummary: rs, routingContext: ctx, deadlineMs: 500 });
    expect(batch.boundary).toBe('route');
    expect(batch.questions).toHaveLength(1);
    expect(batch.questions[0]).toMatchObject({ decisionKey: ACCEPT_KEY, candidates: CANDS, askProbabilities: true });
    expect(batch.questions[0].candidates).toEqual(ROUTE_SHADOW_QUESTIONS.find((q) => q.decisionKey === ACCEPT_KEY).candidates);
    expect(DECISION_REGISTRY.some((e) => e.decisionKey === ACCEPT_KEY)).toBe(true);
  });

  // V5-03 #81
  it('the state packet is scoped to class and signals: neither the prompt text nor the target path is sent', () => {
    const batch = buildAcceptBatch({ routeSummary: rs, routingContext: ctx, deadlineMs: 500 });
    expect(batch.statePacket).toMatchObject({ taskClass: 'feature', intentSignals: ['implement'], targetClass: 'file-target', riskSignals: ['auth'], execution: { mode: 'build' } });
    const wire = JSON.stringify(batch);
    expect(wire).not.toContain('PRIVATE-PROMPT-TEXT');
    expect(wire).not.toContain('secret-plan.js');
    expect(batch.deadlineMs).toBe(500);
  });

  // V5-03 #81
  it('no request is built when the route has no deterministic intent to compare against', () => {
    expect(buildAcceptBatch({ routeSummary: { intent: {} }, routingContext: ctx })).toBeNull();
  });

  // V5-03 #81
  it('an option excluded by the actual constraints is never available to the answer, while the same answer applies when it is available', () => {
    const policy = resolveAcceptPolicy(CFG(), 'default');
    const args = { decisionKey: ACCEPT_KEY, deterministicValue: 'mutation', candidates: CANDS, result: ans('delivery', 0.99), policy };
    expect(decideAcceptance(args)).toMatchObject({ applied: true, value: 'delivery' });
    expect(decideAcceptance({ ...args, excluded: ['delivery'] })).toMatchObject({ applied: false, reason: 'off-candidate', value: 'mutation' });
  });
});

describe('V5-03 unchanged findings are reused', () => {
  // V5-03 #97
  it('a stored finding answers the same prompt again with no new request and is dropped for a changed prompt', async () => {
    expect(hasAcceptCachedResult(root, 'fix the parser')).toBe(false);
    writeAcceptCachedResult(root, 'fix the parser', ans('investigation'), null);
    expect(hasAcceptCachedResult(root, 'fix the parser')).toBe(true);
    expect(hasAcceptCachedResult(root, 'fix the parser now')).toBe(false);
    const first = await apply('fix the parser');
    const second = await apply('fix the parser');
    expect(first.rs.intent.kind).toBe('investigation');
    expect(second.rs.intent.kind).toBe('investigation');
    expect(second.outcome.receipt).toEqual(first.outcome.receipt);
    const changed = await apply('fix the parser now');
    expect(changed.rs.intent.kind).toBe('mutation');
    expect(changed.outcome.reason).toBe('unavailable');
  });

  // V5-03 #97
  it('only definitive answers are kept: a timeout is not stored, so a later pass may ask again', () => {
    writeAcceptCachedResult(root, 'p', { status: 'timeout' }, null);
    writeAcceptCachedResult(root, 'q', { status: 'unavailable' }, null);
    expect(hasAcceptCachedResult(root, 'p')).toBe(false);
    expect(hasAcceptCachedResult(root, 'q')).toBe(false);
    writeAcceptCachedResult(root, 'r', { status: 'abstained' }, null);
    expect(hasAcceptCachedResult(root, 'r')).toBe(true);
  });
});

describe('V5-03 ready condition for the production decision seam', () => {
  // V5-03 #55
  it('policy, stage and owner grant each gate readiness; with all three the answer applies', async () => {
    writeAcceptCachedResult(root, 'p', ans('review'), null);
    const ready = await apply('p', CFG());
    expect(ready.outcome).toMatchObject({ applied: true, value: 'review' });
    for (const [name, cfg] of [
      ['stage off', CFG({ stage: 'off' })],
      ['stage shadow', CFG({ stage: 'shadow' })],
      ['plane disabled', CFG({ enabled: false })],
      ['accept not granted', CFG({}, { enabled: false })],
    ]) {
      const stage = cfg.decisionPlane.stage;
      expect(resolveAcceptPolicy(cfg, stage).enabled, name).toBe(false);
      // a disabled policy never touches the route
      const rs = route();
      expect(applyRouteDecisionAccept({ rootDir: root, config: cfg, routeSummary: rs, promptText: 'p' }), name).toBeNull();
      expect(rs.intent.kind, name).toBe('mutation');
    }
  });

  // V5-03 #55
  it('the source condition: no stored answer is not ready, and a non-accepted or invalid answer never applies', async () => {
    expect((await apply('none')).outcome).toMatchObject({ applied: false, reason: 'unavailable' });
    writeAcceptCachedResult(root, 'abst', { status: 'abstained' }, null);
    expect((await apply('abst')).outcome).toMatchObject({ applied: false, reason: 'unavailable' });
    const bad = { status: 'accepted', answers: [{ decisionKey: ACCEPT_KEY, value: 'review', confidence: 0.99, validationStatus: 'invalid' }] };
    writeAcceptCachedResult(root, 'bad', bad, null);
    expect((await apply('bad')).outcome).toMatchObject({ applied: false, reason: 'invalid-answer' });
  });

  // V5-03 #55
  it('the execution state condition: a high-risk route is not relaxed to informational, a normal route is', async () => {
    writeAcceptCachedResult(root, 'risk', ans('informational', 0.99), null);
    expect((await apply('risk', CFG(), route('high-risk'))).outcome).toMatchObject({ applied: false, reason: 'guard-blocked' });
    expect((await apply('risk', CFG(), route('normal'))).outcome).toMatchObject({ applied: true, value: 'informational' });
  });

  // V5-03 #55
  it('the execution state condition: a mission controller change after the answer was fetched refuses it', async () => {
    const { ensureMission } = await import('../../template_project/.claude/ukit/runtime/mission/store.mjs');
    const { acquireController } = await import('../../template_project/.claude/ukit/runtime/mission/controller.mjs');
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 's1' });
    const lease = await acquireController({ projectRoot: root, missionId, sessionKey: 's1' });
    expect(lease.ok).toBe(true);
    writeAcceptCachedResult(root, 'ctl', ans('review'));
    expect((await apply('ctl')).outcome).toMatchObject({ applied: true, value: 'review' });
    const other = await acquireController({ projectRoot: root, missionId, sessionKey: 's2', now: Date.now() + 3 * 3600 * 1000 }); // s1 lease expired by then: takeover bumps the generation
    expect(other.ok).toBe(true);
    expect((await apply('ctl')).outcome).toMatchObject({ applied: false, reason: 'controller-changed' });
  });
});

describe('V5-03 canonical evidence producer for the decision seam', () => {
  // V5-03 #53
  it('every applied recommendation lands one decisions.tsv row from the route boundary linked to the decision key, model and values', async () => {
    writeAcceptCachedResult(root, 'ev', ans('review'), null);
    const { outcome } = await apply('ev');
    expect(outcome.applied).toBe(true);
    const rows = tsv().trim().split('\n').filter((l) => l.includes('accept-applied'));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain('route-applied');
    expect(rows[0]).toContain(`keys=${ACCEPT_KEY}`);
    expect(rows[0]).toContain('prev=mutation new=review');
    expect(rows[0]).toContain('model=stub-model');
    // the in-route receipt and the row are the same decision
    expect(outcome.receipt).toMatchObject({ decisionKey: ACCEPT_KEY, previousValue: 'mutation', appliedValue: 'review' });
  });

  // V5-03 #53
  it('a refused recommendation produces no applied row, so diagnostics only link to real applications', async () => {
    writeAcceptCachedResult(root, 'lo', ans('review', 0.3), null);
    const { outcome } = await apply('lo');
    expect(outcome).toMatchObject({ applied: false, reason: 'low-confidence' });
    expect(tsv()).not.toContain('accept-applied');
  });
});
