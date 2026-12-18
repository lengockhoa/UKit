// @test-size medium
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { addEvidence, confirmMutation, guardCommand, intendMutation, nextStep, readPlan, recordRelease, renderPlan, setCandidate, setPlan, updateMilestone } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { languageInstruction, resolveLanguagePolicy } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';

afterEach(cleanRoots);
const P = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const check = (c) => closureCheck({ ...P(c), sessionKey: c.sessionKey });
async function req(c, text) {
  const r = await recordPrompt({ ...P(c), sessionKey: c.sessionKey, text });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text });
  const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths: ['src/a'] });
  const ac = g.addAc({ taskId: t.id, reqId: rq.id });
  g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#1' });
  await persistGraph(g, c);
}

describe('w152 operation effect reconciliation', () => {
  // V5-10 #81
  it('an intent without a receipt forces reconcile-mutation, refuses a replay and never reads as complete', async () => {
    const c = await setup();
    await setPlan({ ...P(c), objective: 'ship', milestones: [{ id: 'M1', title: 'ship' }] });
    await intendMutation({ ...P(c), id: 'pub', action: 'npm publish', target: 'pkg@1.0.0' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(nextStep(st)).toMatchObject({ kind: 'reconcile-mutation', mutations: [{ id: 'pub', action: 'npm publish', target: 'pkg@1.0.0' }] });
    expect(st.complete).toBe(false);
    expect(await intendMutation({ ...P(c), id: 'pub', action: 'npm publish', target: 'pkg@1.0.0' })).toMatchObject({ ok: false, reason: 'unreconciled-intent' });
    await confirmMutation({ ...P(c), id: 'pub', outcome: 'success', ref: 'registry shows 1.0.0' });
    expect(await intendMutation({ ...P(c), id: 'pub', action: 'npm publish', target: 'pkg@1.0.0' })).toMatchObject({ ok: false, reason: 'already-done' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).not.toBe('reconcile-mutation');
  });
});

describe('w152 delivery and publication', () => {
  // V5-10 #461
  it('a recorded release stays intermediate while milestones are open and only the last milestone completes the parent', async () => {
    const c = await setup();
    await setPlan({ ...P(c), objective: 'v5 integration', milestones: [{ id: 'M1', title: 'slice' }, { id: 'M2', title: 'rest' }] });
    await updateMilestone({ ...P(c), id: 'M1', status: 'done' });
    await recordRelease({ ...P(c), version: '1.0.0', verifiedRef: 'post.json' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.complete).toBe(false);
    expect(renderPlan(st)).toMatch(/last release 1\.0\.0@latest.*intermediate unless all milestones are done/);
    await updateMilestone({ ...P(c), id: 'M2', status: 'done' });
    expect(readPlan(c.projectRoot, c.missionId).complete).toBe(true);
  });
  // V5-10 #463
  it('a consumer update requirement stays open after publish and registry proof until consumer verification is recorded', async () => {
    const c = await setup();
    await req(c, 'publish to npm and run a consumer update test');
    await setPlan({ ...P(c), objective: 'ship', milestones: [{ id: 'M1', title: 'ship' }] });
    await intendMutation({ ...P(c), id: 'pub', action: 'npm publish', target: 'pkg@1.0.0' });
    await confirmMutation({ ...P(c), id: 'pub', outcome: 'success', ref: 'npm publish ok' });
    await recordRelease({ ...P(c), version: '1.0.0', verifiedRef: 'post-publish.json' });
    expect((await check(c)).release).toMatchObject({ code: 'release-consumer-proof-missing', missing: ['consumer'] });
    await recordRelease({ ...P(c), version: '1.0.0', consumerRef: 'consumer-update.log' });
    const r = await check(c);
    expect(r.release).toBeUndefined();
    expect(r.verdict).toBe('closable');
  });
  // V5-10 #472
  it('the publish command is refused until every release gate is met on the current candidate, then allowed', async () => {
    const c = await setup();
    await setPlan({ ...P(c), objective: 'ship', milestones: [{ id: 'M1', title: 'ship' }] });
    await setCandidate({ ...P(c), id: 'cand-1', version: '1.0.0' });
    const g1 = guardCommand('npm publish', { st: readPlan(c.projectRoot, c.missionId) });
    expect(g1).toMatchObject({ allowed: false, reason: 'release-gate', decision: 'not-eligible' });
    expect(g1.missing).toEqual(['release-verify', 'review']);
    await addEvidence({ ...P(c), kind: 'release-verify', ref: 'verify.json' });
    await addEvidence({ ...P(c), kind: 'review', ref: 'review.md' });
    expect(guardCommand('npm publish', { st: readPlan(c.projectRoot, c.missionId), configChannel: 'latest' })).toMatchObject({ allowed: true, kind: 'publish' });
    await setCandidate({ ...P(c), id: 'cand-2', version: '1.0.0' });
    expect(guardCommand('npm publish', { st: readPlan(c.projectRoot, c.missionId), configChannel: 'latest' })).toMatchObject({ allowed: false, reason: 'release-gate' });
  });
});

describe('w152 working language', () => {
  // V5-10 #16
  it('the operating language defaults to English and a Vietnamese prompt still has workers briefed in English', () => {
    expect(resolveLanguagePolicy({}).operating).toBe('en');
    const text = languageInstruction({ lang: 'vi', promptId: 'P-1', delivery: 'vi' });
    expect(text).toMatch(/think, plan, code and brief workers in English/);
  });
});
