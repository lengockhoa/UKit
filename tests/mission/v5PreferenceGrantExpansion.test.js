// V5-14 established default (saved preference) + candidate-bound release grant; V5-15 optional expansion API.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { decideAcceptance, resolveAcceptPolicy } from '../../src/decision/accept.js';
import { buildDefaultRuntimeConfig, validateRuntimeConfig } from '../../src/core/runtimeConfig.js';
import {
  setPlan, setCandidate, addEvidence, updateMilestone, grantRelease, proposeExpansion, decideExpansion, readPlan, nextStep, publishDecision, renderPlan,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);

const KEY = 'route.intent-kind.v1';
const CANDS = ['informational', 'mutation', 'investigation', 'review', 'delivery'];
const tie = { status: 'accepted', contractVersion: 'c1', observedModel: 'gpt-6-luna', answers: [{ decisionKey: KEY, value: 'review', confidence: 0.46, probabilities: { review: 0.46, mutation: 0.44 }, validationStatus: 'valid' }] };
const withPrefs = (preferences) => {
  const cfg = buildDefaultRuntimeConfig();
  cfg.decisionPlane.accept = { ...cfg.decisionPlane.accept, preferences };
  return resolveAcceptPolicy(cfg, 'default');
};
const read = (c) => readPlan(c.projectRoot, c.missionId);

describe('V5-14 established default', () => {
  it('a saved preference among the tied options applies automatically, with its reason on the receipt', () => {
    const o = decideAcceptance({ decisionKey: KEY, deterministicValue: 'investigation', candidates: CANDS, result: tie, policy: withPrefs({ [KEY]: 'mutation' }) });
    expect(o).toMatchObject({ applied: true, value: 'mutation', reason: 'saved-preference' });
    expect(o.choice).toBeUndefined();
    expect(o.receipt).toMatchObject({ applied: true, reason: 'saved-preference', appliedValue: 'mutation', previousValue: 'investigation' });
  });
  it('a preference outside the tie, or one the high-risk guard refuses, still yields the one simple choice', () => {
    const outside = decideAcceptance({ decisionKey: KEY, deterministicValue: 'mutation', candidates: CANDS, result: tie, policy: withPrefs({ [KEY]: 'delivery' }) });
    expect(outside).toMatchObject({ applied: false, reason: 'equivalent-options' });
    const guarded = decideAcceptance({ decisionKey: KEY, deterministicValue: 'mutation', candidates: CANDS, result: { ...tie, answers: [{ ...tie.answers[0], probabilities: { informational: 0.46, mutation: 0.44 }, value: 'informational' }] }, policy: withPrefs({ [KEY]: 'informational' }), guard: (v) => v !== 'informational' });
    expect(guarded).toMatchObject({ applied: false, reason: 'equivalent-options' });
  });
  it('config validation rejects a malformed preferences map and accepts a valid one', () => {
    const cfg = buildDefaultRuntimeConfig();
    cfg.decisionPlane.accept = { ...cfg.decisionPlane.accept, preferences: { [KEY]: 7 } };
    expect(validateRuntimeConfig(cfg).errors.join('\n')).toMatch(/decisionPlane\.accept\.preferences/);
    cfg.decisionPlane.accept.preferences = { [KEY]: 'mutation' };
    expect(validateRuntimeConfig(cfg).errors.join('\n')).not.toMatch(/preferences/);
  });
});

describe('V5-14 candidate-bound release grant', () => {
  it('blocks only publication until a grant for this version and candidate exists', async () => {
    const c = await setup('codex');
    await setPlan({ ...c, objective: 'ship 2.0.0', releaseGates: ['release-verify', 'review', 'release-grant'], milestones: [{ id: 'docs', title: 'docs' }, { id: 'publish', title: 'publish', after: ['docs'] }] });
    await setCandidate({ ...c, id: 'cand-1', version: '2.0.0' });
    await addEvidence({ ...c, kind: 'release-verify', ref: 'rv' });
    await addEvidence({ ...c, kind: 'review', ref: 'rev' });
    expect(publishDecision(read(c), { version: '2.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
    expect(nextStep(read(c))).toMatchObject({ kind: 'milestone', milestone: 'docs' }); // independent work moves
    await grantRelease({ ...c, version: '1.9.9', by: 'owner' }); // another version is not this grant
    expect(publishDecision(read(c), { version: '2.0.0' }).missing).toEqual(['release-grant']);
    expect((await grantRelease({ ...c, version: '2.0.0', by: 'owner' })).ok).toBe(true);
    expect(publishDecision(read(c), { version: '2.0.0' })).toEqual({ decision: 'eligible', missing: [] });
    await setCandidate({ ...c, id: 'cand-2', version: '2.0.0' }); // changed candidate -> grant must be reconsidered
    expect(publishDecision(read(c), { version: '2.0.0' }).missing).toEqual(['release-verify', 'review', 'release-grant']);
  });
  it('plans without the release-grant gate keep the default gates (no new requirement)', async () => {
    const c = await setup('codex');
    await setPlan({ ...c, objective: 'ship', milestones: [{ id: 'publish', title: 'publish' }] });
    await setCandidate({ ...c, id: 'cand-1', version: '1.0.0' });
    await addEvidence({ ...c, kind: 'release-verify', ref: 'rv' });
    await addEvidence({ ...c, kind: 'review', ref: 'rev' });
    expect(publishDecision(read(c), { version: '1.0.0' }).decision).toBe('eligible');
  });
});

describe('V5-15 optional expansion', () => {
  it('a proposed rewrite never holds the accepted scope open; declining keeps it out', async () => {
    const c = await setup('codex');
    await setPlan({ ...c, objective: 'fast scoped fix', milestones: [{ id: 'fix', title: 'scoped fix' }] });
    expect((await proposeExpansion({ ...c, id: 'rw', title: 'rewrite router core', evidence: 'route-task.mjs 347 KB', modules: ['route-task.mjs'], value: 'faster cold start' })).ok).toBe(true);
    expect(renderPlan(read(c))).toMatch(/optional expansion awaiting owner decision .*rw rewrite router core/);
    await updateMilestone({ ...c, id: 'fix', status: 'done' });
    let st = read(c);
    expect(st.complete).toBe(true);
    expect(nextStep(st)).toEqual({ kind: 'complete' });
    expect((await decideExpansion({ ...c, id: 'rw', decision: 'declined' })).ok).toBe(true);
    st = read(c);
    expect(st.expansions[0]).toMatchObject({ id: 'rw', status: 'declined', modules: ['route-task.mjs'] });
    expect(st.milestones.map((m) => m.id)).toEqual(['fix']);
    expect(await decideExpansion({ ...c, id: 'rw', decision: 'accepted' })).toEqual({ ok: false, reason: 'already-declined' });
  });
  it('the bounded expansion list never evicts an accepted entry, so its milestone survives 21 later proposals + a revision', async () => {
    const c = await setup('codex');
    await setPlan({ ...c, objective: 'fix', milestones: [{ id: 'fix', title: 'fix' }] });
    await proposeExpansion({ ...c, id: 'rw', title: 'rewrite' });
    await decideExpansion({ ...c, id: 'rw', decision: 'accepted' });
    for (let i = 0; i < 21; i += 1) await proposeExpansion({ ...c, id: `p${i}`, title: `idea ${i}` });
    let st = read(c);
    expect(st.expansions).toHaveLength(20);
    expect(st.expansions.find((x) => x.id === 'rw')).toMatchObject({ status: 'accepted' });
    expect(st.expansions.some((x) => x.id === 'p0' || x.id === 'p1')).toBe(false); // oldest undecided evicted
    await setPlan({ ...c, objective: 'fix r2', milestones: [{ id: 'fix', title: 'fix' }] });
    st = read(c);
    expect(st.milestones.map((m) => m.id)).toEqual(['fix', 'x-rw']);
  });
  it('without a plan, grant and propose refuse (no-plan) instead of reporting a record the fold would drop', async () => {
    const c = await setup('codex');
    expect(await grantRelease({ ...c, version: '1.0.0' })).toEqual({ ok: false, reason: 'no-plan' });
    expect(await proposeExpansion({ ...c, id: 'rw', title: 'rewrite' })).toEqual({ ok: false, reason: 'no-plan' });
  });
  it('an owner-accepted expansion becomes milestone x-<id> and survives a plan revision', async () => {
    const c = await setup('codex');
    await setPlan({ ...c, objective: 'fix', milestones: [{ id: 'fix', title: 'fix' }] });
    await proposeExpansion({ ...c, id: 'rw', title: 'rewrite router core' });
    expect(await decideExpansion({ ...c, id: 'nope', decision: 'accepted' })).toEqual({ ok: false, reason: 'unknown-expansion' });
    await decideExpansion({ ...c, id: 'rw', decision: 'accepted' });
    expect(read(c).milestones.map((m) => m.id)).toEqual(['fix', 'x-rw']);
    await setPlan({ ...c, objective: 'fix r2', milestones: [{ id: 'fix', title: 'fix', status: 'done' }] });
    const st = read(c);
    expect(st.milestones.map((m) => m.id)).toEqual(['fix', 'x-rw']);
    expect(nextStep(st)).toMatchObject({ kind: 'milestone', milestone: 'x-rw' });
  });
});
