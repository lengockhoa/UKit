// @test-size small
// b29 lane A3 — V5-17:154: a decision whose validity depends on its inputs is bound to them. The route
// accept decision is keyed to its prompt/task (a cached answer for one task never applies to another),
// must sit inside the current candidates, and is re-checked against the current deterministic
// requirement (baseline + the current route's guard). Real adapter + real accept cache file; the only
// stand-in is the cached gateway answer bytes. 3 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  applyRouteDecisionAccept,
  writeAcceptCachedResult,
  ACCEPT_KEY,
} from '../../../template_project/.claude/ukit/index/decision-accept-route.mjs';

const CFG = { decisionPlane: { enabled: true, stage: 'default', accept: { enabled: true } } };
const ans = (value, probabilities) => ({
  status: 'accepted',
  contractVersion: 'c1',
  observedModel: 'stub-model',
  answers: [{ decisionKey: ACCEPT_KEY, value, confidence: 0.95, validationStatus: 'valid', probabilities }],
});

let root;
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b29a3-dec-'))); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const route = (promptText, { kind = 'mutation', floor = 'normal' } = {}) => {
  const routeSummary = { intent: { kind }, riskFloor: { floor } };
  const outcome = applyRouteDecisionAccept({ rootDir: root, config: CFG, routeSummary, promptText });
  return { routeSummary, outcome };
};

describe('V5-17:154 decision binding to task, requirement, candidate', () => {
  it('[A3-17154-task] a decision cached for one prompt task is invalidated on a different task — the deterministic requirement stays in force', async () => {
    writeAcceptCachedResult(root, 'refactor the report page', ans('review', { review: 0.9, mutation: 0.05 }), null);
    // bound task: the answer applies to the prompt it was asked for
    const own = route('refactor the report page');
    expect(own.outcome).toMatchObject({ applied: true, value: 'review' });
    expect(own.routeSummary.intent.kind).toBe('review');
    expect(own.routeSummary.decisionPlane.accept).toMatchObject({
      applied: true, appliedValue: 'review', previousValue: 'mutation', decisionKey: ACCEPT_KEY,
    });
    // bound task changes: the same cache file holds nothing for the other prompt, so the
    // decision is not applied there and the deterministic requirement stays.
    const other = route('fix the login crash');
    expect(other.outcome).toMatchObject({ applied: false, reason: 'unavailable' });
    expect(other.routeSummary.intent.kind).toBe('mutation');
    expect(other.routeSummary.decisionPlane.accept).toMatchObject({
      applied: false, reason: 'unavailable', appliedValue: 'mutation', previousValue: 'mutation',
    });
  });

  it('[A3-17154-candidate] an answer outside the current candidates is refused and the route keeps its deterministic value', async () => {
    // the candidate set is the route question's own shortlist; a value outside it is not the decision.
    writeAcceptCachedResult(root, 'deploy the staging build', ans('deploy-to-prod', { 'deploy-to-prod': 0.99 }), null);
    const r = route('deploy the staging build');
    expect(r.outcome).toMatchObject({ applied: false, reason: 'off-candidate', value: 'mutation' });
    expect(r.routeSummary.intent.kind).toBe('mutation');
    expect(r.routeSummary.decisionPlane.accept).toMatchObject({ applied: false, reason: 'off-candidate', appliedValue: 'mutation' });
  });

  it('[A3-17154-requirement] the current requirement re-checks a cached answer: the high-risk guard refuses the same answer the normal route accepts', async () => {
    writeAcceptCachedResult(root, 'relax the read-only report', ans('informational', { informational: 0.92, mutation: 0.05 }), null);
    // the high-risk requirement refuses the informational answer (guard depends on the current route)
    const risky = route('relax the read-only report', { floor: 'high-risk' });
    expect(risky.outcome).toMatchObject({ applied: false, reason: 'guard-blocked' });
    expect(risky.routeSummary.intent.kind).toBe('mutation');
    // the same cached answer against a normal requirement is a valid candidate decision
    const normal = route('relax the read-only report');
    expect(normal.outcome).toMatchObject({ applied: true, value: 'informational' });
    expect(normal.routeSummary.intent.kind).toBe('informational');
  });
});
