// @test-size medium
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { confirmMutation, intendMutation, readPlan, reconcile, setCandidate, setPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const P = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const mut = (c, id = 'pub') => readPlan(c.projectRoot, c.missionId).mutations.find((m) => m.id === id);
async function plan(c) { await setPlan({ ...P(c), objective: 'ship', milestones: [{ id: 'M1', title: 'ship' }] }); }

describe('w152 receipt provenance', () => {
  // V5-10 #74
  it('intent and receipt each keep their own producing session and controller generation', async () => {
    const c = await setup(); await plan(c);
    expect((await acquireController({ ...P(c), sessionKey: 'sess-A' })).generation).toBe(1);
    await intendMutation({ ...P(c), id: 'pub', action: 'npm publish', target: 'pkg@1', sessionKey: 'sess-A' });
    expect((await acquireController({ ...P(c), sessionKey: 'sess-B', now: Date.now() + 3600e3 })).generation).toBe(2);
    expect((await confirmMutation({ ...P(c), id: 'pub', outcome: 'success', ref: 'registry ok', sessionKey: 'sess-B' })).ok).toBe(true);
    expect(mut(c)).toMatchObject({ status: 'success', by: { session: 'sess-A', generation: 1 }, receiptBy: { session: 'sess-B', generation: 2 } });
  });
  // V5-10 #74
  it('callers that pass no session still work: the receipt settles the intent and carries no producer fields', async () => {
    const c = await setup(); await plan(c);
    await intendMutation({ ...P(c), id: 'pub', action: 'npm publish' });
    expect((await confirmMutation({ ...P(c), id: 'pub', outcome: 'absent' })).ok).toBe(true);
    const m = mut(c);
    expect(m.status).toBe('absent');
    expect(m).not.toHaveProperty('by');
    expect(m).not.toHaveProperty('receiptBy');
  });
  // V5-10 #74
  it('an identical repeat receipt is idempotent while a conflicting one is refused, so a retrying caller cannot rewrite the outcome', async () => {
    const c = await setup(); await plan(c);
    await intendMutation({ ...P(c), id: 'pub', action: 'npm publish' });
    await confirmMutation({ ...P(c), id: 'pub', outcome: 'success', ref: 'r1' });
    expect(await confirmMutation({ ...P(c), id: 'pub', outcome: 'success', ref: 'r1' })).toMatchObject({ ok: true, duplicate: true });
    expect(await confirmMutation({ ...P(c), id: 'pub', outcome: 'absent' })).toMatchObject({ ok: false, reason: 'already-success' });
    expect(mut(c)).toMatchObject({ status: 'success', ref: 'r1' });
  });
  // V5-10 #74
  it('a receipt with no recorded intent is refused instead of fabricating a success', async () => {
    const c = await setup(); await plan(c);
    expect(await confirmMutation({ ...P(c), id: 'ghost', outcome: 'success' })).toMatchObject({ ok: false, reason: 'unknown-mutation' });
    expect(readPlan(c.projectRoot, c.missionId).mutations).toEqual([]);
  });
});

describe('w152 reconciliation of an unreceipted effect', () => {
  // V5-10 #81
  it('reconcile reports an intent without receipt, says the HEAD moved when it did, and tells the caller never to replay', async () => {
    const c = await setup(); await plan(c);
    await intendMutation({ ...P(c), id: 'pub', action: 'git push', target: 'origin/main', head: 'aaaaaaaa11111111' });
    const same = reconcile(readPlan(c.projectRoot, c.missionId), { head: 'aaaaaaaa11111111' });
    expect(same.mismatches).toHaveLength(1);
    expect(same.mismatches[0]).toContain('mutation pub (git push) has an intent but no receipt');
    expect(same.mismatches[0]).not.toContain('HEAD moved');
    expect(same.actions[0]).toContain('never replay blindly');
    const moved = reconcile(readPlan(c.projectRoot, c.missionId), { head: 'bbbbbbbb22222222' });
    expect(moved.mismatches[0]).toContain('HEAD moved since the intent (aaaaaaaa -> bbbbbbbb): it probably happened');
  });
  // V5-10 #81
  it('an intent made on a superseded candidate is named as such, and a settled mutation is no longer reported', async () => {
    const c = await setup(); await plan(c);
    await setCandidate({ ...P(c), id: 'cand-1' });
    await intendMutation({ ...P(c), id: 'pub', action: 'npm publish' });
    await setCandidate({ ...P(c), id: 'cand-2' });
    expect(reconcile(readPlan(c.projectRoot, c.missionId), {}).mismatches[0]).toMatch(/superseded candidate/);
    await confirmMutation({ ...P(c), id: 'pub', outcome: 'success' });
    expect(reconcile(readPlan(c.projectRoot, c.missionId), {}).mismatches).toEqual([]);
  });
});
