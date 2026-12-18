// b21 lane 3: V5-07:011 — routine reversible details are decided with established defaults and eligible Unic Decision
// recommendations, through the real route accept entry point (applyRouteDecisionAccept) and the shipped registry.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyRouteDecisionAccept } from '../../../template_project/.claude/ukit/index/decision-accept-route.mjs';
import { ACCEPT_DECISION_KEYS } from '../../../template_project/.claude/ukit/index/decision-accept.mjs';
import { buildDefaultRuntimeConfig } from '../../../src/core/runtimeConfig.js';
import { listDecisions, validateEntry, getDecision } from '../../../src/decision/registry.js';

const roots = [];
afterEach(() => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); });
const mk = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'b21-l3-dec-')); roots.push(d); return d; };
const KEY = 'route.intent-kind.v1';
const answer = (value, confidence, probabilities) => ({ status: 'accepted', contractVersion: 'c1', observedModel: 'gpt-6-luna', answers: [{ decisionKey: KEY, value, confidence, probabilities, validationStatus: 'valid' }] });
const run = (cachedResult, routeSummary = { intent: { kind: 'mutation' } }) => {
  const out = applyRouteDecisionAccept({ rootDir: mk(), config: buildDefaultRuntimeConfig(), routeSummary, cachedResult });
  return { out, routeSummary };
};

describe('V5-07:011 routine reversible details: established defaults + eligible Unic Decision recommendations', () => {
  it('[V5-07:011] an eligible clear recommendation is applied to the routine route detail with a receipt and no owner question; an unavailable, low-confidence, off-candidate or guard-blocked answer keeps the established default', () => {
    // eligible: in candidates, confidence >= threshold, guard passes -> applied, the route detail changes
    const ok = run(answer('review', 0.95, { review: 0.9, mutation: 0.05 }));
    expect(ok.out).toMatchObject({ applied: true, value: 'review' });
    expect(ok.out.choice).toBeUndefined();
    expect(ok.routeSummary.intent.kind).toBe('review');
    expect(ok.routeSummary.decisionPlane.accept).toMatchObject({ applied: true, previousValue: 'mutation', appliedValue: 'review', eligibility: { source: 'model', inCandidates: true, confidenceAtLeast: 0.8 } });

    // not eligible -> the established deterministic default stays, still without asking the owner
    const cases = [
      [{ status: 'unavailable' }, 'unavailable'],
      [answer('review', 0.6, { review: 0.6, mutation: 0.2 }), 'low-confidence'],
      [answer('ship-it', 0.99, { 'ship-it': 0.99 }), 'off-candidate'],
    ];
    for (const [res, why] of cases) {
      const r = run(res);
      expect(r.out).toMatchObject({ applied: false, value: 'mutation', reason: why });
      expect(r.out.choice).toBeUndefined();
      expect(r.routeSummary.intent.kind).toBe('mutation');
    }
    // the high-risk floor is a deterministic guard: a model answer cannot relax a high-risk route to informational
    const hr = run(answer('informational', 0.97, { informational: 0.97 }), { intent: { kind: 'mutation' }, riskFloor: { floor: 'high-risk' } });
    expect(hr.out).toMatchObject({ applied: false, reason: 'guard-blocked', value: 'mutation' });
    expect(hr.routeSummary.intent.kind).toBe('mutation');
  });

  it('[V5-07:011] only reversible routine keys may auto-apply: the shipped apply class is exactly the accept keys with a deterministic fallback, and an apply entry touching publish/auth/destructive is rejected by the registry', () => {
    const apply = listDecisions().filter((d) => d.applyClass === 'apply').map((d) => d.decisionKey);
    expect(apply).toEqual([...ACCEPT_DECISION_KEYS]);
    expect(getDecision(KEY).fallbackPolicy).toBe('deterministic-route');
    const base = { ...getDecision(KEY), decisionKey: 'route.test-only.v1' };
    expect(validateEntry(base, 0, new Set())).toEqual([]);
    for (const c of ['publish-gate', 'auth-scope', 'data-loss', 'destructive-op']) {
      expect(validateEntry({ ...base, hardConstraints: [c] }, 0, new Set())).toContain("route.test-only.v1: applyClass 'apply' is not allowed with a publish/auth/data-loss/destructive constraint.");
    }
  });
});
