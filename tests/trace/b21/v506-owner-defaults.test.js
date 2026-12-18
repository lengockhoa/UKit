// b21 lane 4 — owner-established defaults (saved decision preferences in .ukit/storage/config.json
// decisionPlane.accept.preferences) are reused when eligible, through the real route boundary
// (decision-accept-route.mjs applyRouteDecisionAccept → decision-accept.mjs decideAcceptance).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyRouteDecisionAccept, writeAcceptCachedResult, ACCEPT_KEY } from '../../../template_project/.claude/ukit/index/decision-accept-route.mjs';

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'b21-l4-pref-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });
const CFG = (preferences) => ({ decisionPlane: { enabled: true, stage: 'default', accept: { enabled: true, ...(preferences ? { preferences } : {}) } } });
const ans = (value, probabilities) => ({ status: 'accepted', contractVersion: 'c1', observedModel: 'm', answers: [{ decisionKey: ACCEPT_KEY, value, confidence: 0.95, validationStatus: 'valid', probabilities }] });
const TIE = { informational: 0.46, review: 0.45, mutation: 0.05 }; // informational is the model's (narrow) recommendation
const run = async (config, floor = 'normal') => {
  const rs = { intent: { kind: 'mutation' }, riskFloor: { floor } };
  const o = applyRouteDecisionAccept({ rootDir: root, config, routeSummary: rs, promptText: 'tie' });
  await o?.logged;
  return { o, rs };
};

describe('V5-06 owner-established defaults', () => {
  it('[V5-06:085] an eligible saved owner default (one of the genuinely tied options, guard passes) is reused — applied to the route without asking, even over the model\'s narrow pick — while an ineligible one (not among the tied options, or blocked by the high-risk guard) is not applied and the owner gets the choice', async () => {
    writeAcceptCachedResult(root, 'tie', ans('informational', TIE), null);
    // eligible: the owner's saved default "review" settles the tie, beating the model's narrow "informational"
    const used = await run(CFG({ [ACCEPT_KEY]: 'review' }));
    expect(used.o).toMatchObject({ applied: true, value: 'review', reason: 'saved-preference' });
    expect(used.o.choice).toBeUndefined();
    expect(used.rs.intent.kind).toBe('review');
    expect(used.o.receipt.eligibility).toEqual({ source: 'saved-preference', tiedOptions: ['informational', 'review'], margin: 0.05, guard: 'passed' });
    // counterfactual: with no saved default the same tie is a one-question owner choice and the route is unchanged
    const none = await run(CFG());
    expect(none.o).toMatchObject({ applied: false, reason: 'equivalent-options' });
    expect(none.o.choice.kind).toBe('simple-choice');
    expect(none.rs.intent.kind).toBe('mutation');
    // ineligible: a saved default that is not one of the tied options is not forced onto the route
    const off = await run(CFG({ [ACCEPT_KEY]: 'mutation' }));
    expect(off.o).toMatchObject({ applied: false, reason: 'equivalent-options' });
    expect(off.o.choice.options.map((x) => x.value)).toEqual(['informational', 'review']);
    // ineligible: the high-risk guard (never downgrade a high-risk route to read-only) blocks reuse of a saved "informational" default
    const okNormal = await run(CFG({ [ACCEPT_KEY]: 'informational' }));
    expect(okNormal.o).toMatchObject({ applied: true, value: 'informational', reason: 'saved-preference' });
    const risky = await run(CFG({ [ACCEPT_KEY]: 'informational' }), 'high-risk');
    expect(risky.o.applied).toBe(false);
    expect(risky.rs.intent.kind).toBe('mutation');
  });
});
