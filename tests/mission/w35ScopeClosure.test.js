// V5-15 scope discipline and closure: development-only completion is not held by release conditions, genuine npm
// delivery stays open until registry and consumer proof, optional expansions never widen the Goal by themselves,
// and changed source invalidates only the proof bound to it.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { closureCheck, wantsPublish } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import {
  setPlan, updateMilestone, readPlan, nextStep, renderPlan, proposeExpansion, decideExpansion, recordRelease,
  intendMutation, confirmMutation,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const P = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const check = (c) => closureCheck({ ...P(c), sessionKey: c.sessionKey });
const read = (c) => readPlan(c.projectRoot, c.missionId);
const write = (c, f, t) => { fs.mkdirSync(path.dirname(path.join(c.projectRoot, f)), { recursive: true }); fs.writeFileSync(path.join(c.projectRoot, f), t); };

// One requirement with a task + AC verified by a test bound to `files`.
async function req(c, text, files = []) {
  const r = await recordPrompt({ ...P(c), sessionKey: c.sessionKey, text });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text });
  const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths: files.length ? files : ['src/a.js'] });
  const ac = g.addAc({ taskId: t.id, reqId: rq.id });
  g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#scoped', ...(files.length ? { files } : {}) });
  await persistGraph(g, c);
  return rq;
}
async function publishReceipt(c) {
  await setPlan({ ...P(c), objective: 'ship', milestones: [{ id: 'M1', title: 'ship' }] });
  await intendMutation({ ...P(c), id: 'pub', action: 'npm publish', target: 'pkg@1.0.0' });
  await confirmMutation({ ...P(c), id: 'pub', outcome: 'success', ref: 'npm publish ok' });
}

describe('V5-15 development-only completion', () => {
  // V5-15 #382 #186
  it('a developer-only scoped change with a real check closes without any release condition', async () => {
    const c = await setup();
    write(c, 'src/parse.js', 'export const v = 1;\n');
    await req(c, 'fix the date parser off-by-one in src/parse.js', ['src/parse.js']);
    const r = await check(c);
    expect(r.verdict).toBe('closable');
    expect(r.release).toBeUndefined();
    expect(r.requirements).toEqual({ total: 1, satisfied: 1 });
  });

  // V5-15 #383 #307
  it('unrelated historical release context does not add a publication condition', async () => {
    const c = await setup();
    await req(c, 'rename the helper in src/a.js; do not publish anything');
    await setPlan({ ...P(c), objective: 'rename', milestones: [{ id: 'M1', title: 'rename', status: 'done' }] });
    await recordRelease({ ...P(c), version: '0.9.0' }); // older, unverified release on record
    const r = await check(c);
    expect(wantsPublish('rename the helper in src/a.js; do not publish anything')).toBe(false);
    expect(r.release).toBeUndefined();
    expect(r.verdict).toBe('closable');
  });
});

describe('V5-15 genuine npm delivery', () => {
  // V5-15 #384 #425
  it('a package delivery keeps its gate open while the development work is already reconciled', async () => {
    const c = await setup();
    await req(c, 'implement the export flag and publish to npm');
    let r = await check(c);
    expect(r.requirements).toEqual({ total: 1, satisfied: 1 }); // development reconciled
    expect(r.release).toMatchObject({ code: 'release-receipt-missing' }); // delivery tracked separately
    expect(r.verdict).toBe('not-closable');
    await publishReceipt(c);
    r = await check(c);
    expect(r.release).toMatchObject({ code: 'release-registry-proof-missing', missing: ['registry'] });
  });

  // V5-15 #187
  it('a delivery that names consumer proof stays open until that proof is recorded', async () => {
    const c = await setup();
    await req(c, 'publish to npm and run a consumer update test');
    await publishReceipt(c);
    await recordRelease({ ...P(c), version: '1.0.0', verifiedRef: 'post-publish.json' });
    expect((await check(c)).release).toMatchObject({ code: 'release-consumer-proof-missing', missing: ['consumer'] });
    await recordRelease({ ...P(c), version: '1.0.0', consumerRef: 'consumer-update.log' });
    expect((await check(c)).verdict).toBe('closable');
  });
});

describe('V5-15 optional expansion', () => {
  // V5-15 #362 #365
  it('two routes with different effect scopes are recorded with their exact expansion condition', async () => {
    const c = await setup('codex');
    await setPlan({ ...P(c), objective: 'fix cart total', milestones: [{ id: 'fix', title: 'narrow fix in cart.mjs' }] });
    await proposeExpansion({ ...P(c), id: 'narrow', title: 'patch total only', modules: ['lib/cart.mjs'], scope: 'one function', value: 'fixes the defect' });
    await proposeExpansion({ ...P(c), id: 'wide', title: 'rewrite pricing module', modules: ['lib/cart.mjs', 'lib/pricing.mjs', 'lib/tax.mjs'], scope: 'needed only if tax rules must change', evidence: 'pricing duplicated in 3 files' });
    const xs = read(c).expansions;
    expect(xs.map((x) => [x.id, x.modules.length, x.status])).toEqual([['narrow', 1, 'proposed'], ['wide', 3, 'proposed']]);
    expect(xs[1].scope).toBe('needed only if tax rules must change');
    expect(xs[1].evidence).toBe('pricing duplicated in 3 files');
  });

  // V5-15 #364 #367 #106
  it('the eligible narrow branch completes under the original Goal while the expansion waits', async () => {
    const c = await setup('codex');
    await setPlan({ ...P(c), objective: 'fix cart total', milestones: [{ id: 'fix', title: 'narrow fix' }] });
    await proposeExpansion({ ...P(c), id: 'wide', title: 'rewrite pricing module', modules: ['lib/pricing.mjs'] });
    expect(nextStep(read(c))).toMatchObject({ kind: 'milestone', milestone: 'fix' });
    await updateMilestone({ ...P(c), id: 'fix', status: 'done' });
    const st = read(c);
    expect(nextStep(st)).toEqual({ kind: 'complete' });
    expect(st.objective).toBe('fix cart total');
    expect(st.milestones.map((m) => m.id)).toEqual(['fix']);
    expect(renderPlan(st)).toMatch(/optional expansion awaiting owner decision \(does not hold this scope open\): wide/);
  });

  // V5-15 #103 #305
  it('an optional rewrite never enters the plan as a dependency unless the owner accepts it', async () => {
    const c = await setup('codex');
    await setPlan({ ...P(c), objective: 'fix', milestones: [{ id: 'fix', title: 'fix' }, { id: 'dep', title: 'upgrade required parser dependency' }] });
    await proposeExpansion({ ...P(c), id: 'rw', title: 'rewrite router core', modules: ['route-task.mjs'] });
    await decideExpansion({ ...P(c), id: 'rw', decision: 'declined' });
    let st = read(c);
    expect(st.milestones.map((m) => m.id)).toEqual(['fix', 'dep']); // required dependency stays, rewrite never added
    await proposeExpansion({ ...P(c), id: 'rw2', title: 'rewrite storage', modules: ['store.mjs'] });
    await decideExpansion({ ...P(c), id: 'rw2', decision: 'accepted' });
    st = read(c);
    expect(st.milestones.map((m) => m.id)).toEqual(['fix', 'dep', 'x-rw2']);
    expect(st.milestones.find((m) => m.id === 'x-rw2').note).toBe('owner-accepted expansion');
  });
});

describe('V5-15 changed source', () => {
  // V5-15 #471
  it('changing the verified source invalidates only the proof bound to it', async () => {
    const c = await setup();
    write(c, 'src/a.js', 'a1\n');
    write(c, 'src/b.js', 'b1\n');
    const ra = await req(c, 'fix a', ['src/a.js']);
    await req(c, 'fix b', ['src/b.js']);
    expect((await check(c)).verdict).toBe('closable');
    write(c, 'src/a.js', 'a2\n');
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.stale).toEqual([{ id: ra.id, files: ['src/a.js'] }]);
    expect(r.requirements.satisfied).toBe(1);
  });
});
