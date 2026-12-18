// @test-size medium
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  setPlan, updateMilestone, proposeExpansion, decideExpansion, readPlan, nextStep, renderPlan, setPlanBlocker,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const st = (c) => readPlan(c.projectRoot, c.missionId);
async function planned() {
  const c = await setup();
  await setPlan({ ...c, objective: 'narrow fix', scope: 'fix parser only', milestones: [{ id: 'm1', title: 'fix parser' }] });
  return c;
}

describe('V5-15 scope expansion handling', () => {
  // V5-15 #301
  it('a proposed broader opportunity stays a separate decision and in-scope work continues', async () => {
    const c = await planned();
    await proposeExpansion({ ...c, id: 'e1', title: 'rewrite tokenizer', evidence: 'slow on big input', value: '2x faster' });
    expect(st(c).expansions).toHaveLength(1);
    expect(st(c).expansions[0].status).toBe('proposed');
    expect(st(c).milestones.map((m) => m.id)).toEqual(['m1']);
    expect(nextStep(st(c))).toMatchObject({ kind: 'milestone', milestone: 'm1' });
  });

  // V5-15 #301
  it('completing the in-scope work completes the plan while an undecided expansion does not hold it open', async () => {
    const c = await planned();
    await proposeExpansion({ ...c, id: 'e1', title: 'rewrite tokenizer' });
    await updateMilestone({ ...c, id: 'm1', status: 'done' });
    expect(nextStep(st(c)).kind).toBe('complete');
    expect(renderPlan(st(c))).toContain('optional expansion awaiting owner decision (does not hold this scope open)');
  });

  // V5-15 #101
  it('only an owner acceptance turns an adjacent idea into scope, as its own x- milestone', async () => {
    const c = await planned();
    await proposeExpansion({ ...c, id: 'e1', title: 'rewrite tokenizer', value: 'faster' });
    await decideExpansion({ ...c, id: 'e1', decision: 'accepted' });
    const ms = st(c).milestones;
    expect(ms.map((m) => m.id)).toEqual(['m1', 'x-e1']);
    expect(ms[1]).toMatchObject({ status: 'pending', note: 'owner-accepted expansion', acceptance: 'faster' });
  });

  // V5-15 #101
  it('a declined expansion adds no milestone and cannot be flipped to accepted afterwards', async () => {
    const c = await planned();
    await proposeExpansion({ ...c, id: 'e1', title: 'rewrite tokenizer' });
    await decideExpansion({ ...c, id: 'e1', decision: 'declined' });
    expect(await decideExpansion({ ...c, id: 'e1', decision: 'accepted' })).toEqual({ ok: false, reason: 'already-declined' });
    expect(st(c).milestones.map((m) => m.id)).toEqual(['m1']);
  });

  // V5-15 #101
  it('an unknown expansion id and an invalid decision are refused', async () => {
    const c = await planned();
    expect(await decideExpansion({ ...c, id: 'nope', decision: 'accepted' })).toEqual({ ok: false, reason: 'unknown-expansion' });
    expect(await decideExpansion({ ...c, id: 'nope', decision: 'maybe' })).toEqual({ ok: false, reason: 'invalid' });
  });

  // V5-15 #405
  it('a broader alternative is carried with its evidence and modules so it is compared only after authorization', async () => {
    const c = await planned();
    await proposeExpansion({ ...c, id: 'e2', title: 'cache parse results', evidence: 'profile shows reparse', modules: ['src/parse.js', 'src/cache.js'], value: 'less repeated work', scope: 'parser' });
    expect(st(c).expansions[0]).toMatchObject({ evidence: 'profile shows reparse', modules: ['src/parse.js', 'src/cache.js'], value: 'less repeated work', status: 'proposed' });
    expect(st(c).milestones).toHaveLength(1);
  });

  // V5-15 #101
  it('accepted expansion survives a plan revision that does not restate it', async () => {
    const c = await planned();
    await proposeExpansion({ ...c, id: 'e1', title: 'rewrite tokenizer' });
    await decideExpansion({ ...c, id: 'e1', decision: 'accepted' });
    await setPlan({ ...c, objective: 'narrow fix', milestones: [{ id: 'm1', title: 'fix parser' }, { id: 'm2', title: 'add test' }] });
    expect(st(c).milestones.map((m) => m.id)).toEqual(['m1', 'm2', 'x-e1']);
  });

  // V5-15 #319
  it('a missing observation stays an open blocker with its exact prerequisite, never a pass', async () => {
    const c = await planned();
    await setPlanBlocker({ ...c, id: 'obs1', cause: 'no authentic benchmark observation', prerequisite: 'run bench on the real host' });
    const s = nextStep(st(c));
    expect(s.kind).toBe('blocked');
    expect(s.blockers[0]).toMatchObject({ id: 'obs1', prerequisite: 'run bench on the real host' });
    expect(nextStep(st(c)).kind).not.toBe('complete');
  });
});
