// V5-10 / A38: a release closes only with registry proof (and consumer proof when required); a bare publish receipt is package proof.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { confirmMutation, intendMutation, publishDecision, readPlan, recordRelease, setPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const P = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
async function req(c, text) {
  const r = await recordPrompt({ ...P(c), sessionKey: c.sessionKey, text });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text });
  const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths: ['src/a'] });
  const ac = g.addAc({ taskId: t.id, reqId: rq.id });
  g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#1' });
  await persistGraph(g, c);
  return rq;
}
async function receipt(c) {
  await setPlan({ ...P(c), objective: 'ship', milestones: [{ id: 'M1', title: 'ship' }] });
  await intendMutation({ ...P(c), id: 'pub', action: 'npm publish', target: 'pkg@1.0.0' });
  await confirmMutation({ ...P(c), id: 'pub', outcome: 'success', ref: 'npm publish ok' });
}

describe('release proof kinds', () => {
  it('a bare publish receipt leaves the release open naming registry proof', async () => {
    const c = await setup();
    await req(c, 'implement export and publish to npm');
    await receipt(c);
    const r = await check(c);
    expect(r.verdict).not.toBe('closable');
    expect(r.release).toMatchObject({ code: 'release-registry-proof-missing', missing: ['registry'] });
    expect(r.items.join(' ')).toMatch(/registry proof/);
  });
  it('registry proof closes a release that does not require a consumer check', async () => {
    const c = await setup();
    await req(c, 'implement export and publish to npm');
    await receipt(c);
    await recordRelease({ ...P(c), version: '1.0.0', verifiedRef: 'post-publish.json' });
    const r = await check(c);
    expect(r.release).toBeUndefined();
    expect(r.verdict).toBe('closable');
  });
  it('merely mentioning consumers does not require consumer proof', async () => {
    const c = await setup();
    await req(c, 'fix the parser and publish to npm so consumers get the fix');
    await receipt(c);
    await recordRelease({ ...P(c), version: '1.0.0', verifiedRef: 'post-publish.json' });
    expect((await check(c)).release).toBeUndefined();
  });
  it('a consumer-named requirement stays open until consumer proof is recorded', async () => {
    const c = await setup();
    await req(c, 'publish to npm and run a consumer update test');
    await receipt(c);
    await recordRelease({ ...P(c), version: '1.0.0', verifiedRef: 'post-publish.json' });
    expect((await check(c)).release).toMatchObject({ code: 'release-consumer-proof-missing', missing: ['consumer'] });
    await recordRelease({ ...P(c), version: '1.0.0', consumerRef: 'consumer-install.log' });
    const r = await check(c);
    expect(r.verdict).toBe('closable');
    expect(readPlan(c.projectRoot, c.missionId).releases[0]).toMatchObject({ verifiedRef: 'post-publish.json', consumerRef: 'consumer-install.log' });
  });
  it('a plan milestone requiring a consumer check also requires consumer proof', async () => {
    const c = await setup();
    await req(c, 'implement export and publish to npm');
    await setPlan({ ...P(c), objective: 'ship', milestones: [{ id: 'M1', title: 'consumer install check' }] });
    await recordRelease({ ...P(c), version: '1.0.0', verifiedRef: 'pp.json' });
    expect((await check(c)).release?.code).toBe('release-consumer-proof-missing');
  });
  it('recordRelease stays backward compatible and idempotent; publishDecision keeps published-unverified', async () => {
    const c = await setup();
    await setPlan({ ...P(c), objective: 'ship', milestones: [{ id: 'M1', title: 'ship' }] });
    expect((await recordRelease({ ...P(c), version: '1.0.0' })).ok).toBe(true);
    expect((await recordRelease({ ...P(c), version: '1.0.0' })).duplicate).toBe(true);
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '1.0.0' }).decision).toBe('published-unverified');
    await recordRelease({ ...P(c), version: '1.0.0', verifiedRef: 'a' });
    expect((await recordRelease({ ...P(c), version: '1.0.0', verifiedRef: 'b' })).duplicate).toBe(true);
    expect(readPlan(c.projectRoot, c.missionId).releases[0].verifiedRef).toBe('a');
  });
});
