// @test-size medium
// V5-15 scope expansion handling (wave 9): an attractive broader option is recorded with its evidence, affected modules
// and value, never holds the accepted scope open, keeps the task authority unchanged until the owner decides, and an
// accepted option becomes an ordinary milestone that survives a plan revision.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  setPlan, proposeExpansion, decideExpansion, readPlan, nextStep, renderPlan, updateMilestone, publishDecision, setCandidate,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const A = (c, x = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...x });
const read = (c) => readPlan(c.projectRoot, c.missionId);
const cli = async (c, ...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return { out: lines.join('\n'), code: process.exitCode }; };
async function planned() {
  const c = await setup('s1');
  await setPlan(A(c, { objective: 'fix rounding in totals', milestones: [{ id: 'M1', title: 'fix rounding' }] }));
  return c;
}
const RW = { id: 'rw', title: 'rewrite totals module in TypeScript', evidence: 'three rounding bugs in 6 months', modules: ['src/totals.js', 'src/export.js'], value: 'type safety for money math', scope: 'src/totals*' };

describe('V5-15 adjacent ideas are recorded, not pursued', () => {
  // V5-15 #105 #102
  it('the broader option keeps its evidence, affected ownership and expected benefit', async () => {
    const c = await planned();
    expect(await proposeExpansion(A(c, RW))).toMatchObject({ ok: true });
    expect(read(c).expansions[0]).toMatchObject({ id: 'rw', status: 'proposed', evidence: 'three rounding bugs in 6 months', modules: ['src/totals.js', 'src/export.js'], value: 'type safety for money math', scope: 'src/totals*' });
  });

  // V5-15 #104 #106
  it('the existing in-scope path stays the next step while the option waits', async () => {
    const c = await planned();
    await proposeExpansion(A(c, RW));
    expect(nextStep(read(c))).toEqual({ kind: 'milestone', milestone: 'M1', action: 'Start M1: fix rounding' });
  });

  // V5-15 #103 #107
  it('an undecided option never holds the accepted scope open: finishing the in-scope work completes the plan', async () => {
    const c = await planned();
    await proposeExpansion(A(c, RW));
    await updateMilestone(A(c, { id: 'M1', status: 'done' }));
    const st = read(c);
    expect(st.complete).toBe(true);
    expect(nextStep(st)).toEqual({ kind: 'complete' });
    expect(renderPlan(st, 4000)).toContain('- optional expansion awaiting owner decision (does not hold this scope open): rw rewrite totals module in TypeScript');
  });

  // V5-15 #107
  it('the task authority is unchanged while optional work awaits a decision: release gates do not move', async () => {
    const c = await planned();
    await setCandidate(A(c, { id: 'cand-1', version: '1.0.1' }));
    const before = publishDecision(read(c), { version: '1.0.1' });
    await proposeExpansion(A(c, RW));
    expect(publishDecision(read(c), { version: '1.0.1' })).toEqual(before);
    expect(read(c).milestones.map((m) => m.id)).toEqual(['M1']);
  });

  // V5-15 #113 #116
  it('a proposal needs an existing plan and a title; it never invents a plan', async () => {
    const c = await setup('s1');
    expect(await proposeExpansion(A(c, RW))).toEqual({ ok: false, reason: 'no-plan' });
    const p = await planned();
    expect(await proposeExpansion(A(p, { id: 'x' }))).toEqual({ ok: false, reason: 'invalid' });
  });
});

describe('V5-15 owner decision on an expansion', () => {
  // V5-15 #108 #115
  it('an accepted option becomes an ordinary pending milestone that another session can continue from state', async () => {
    const c = await planned();
    await proposeExpansion(A(c, RW));
    await decideExpansion(A(c, { id: 'rw', decision: 'accepted' }));
    const st = read(c);
    expect(st.milestones.find((m) => m.id === 'x-rw')).toEqual({ id: 'x-rw', title: 'rewrite totals module in TypeScript', acceptance: 'type safety for money math', status: 'pending', note: 'owner-accepted expansion', evidenceRefs: [] });
    await updateMilestone(A(c, { id: 'M1', status: 'done' }));
    expect(nextStep(read(c))).toMatchObject({ kind: 'milestone', milestone: 'x-rw' });
  });

  // V5-15 #106
  it('a declined option adds nothing to the plan and is no longer listed as awaiting a decision', async () => {
    const c = await planned();
    await proposeExpansion(A(c, RW));
    await decideExpansion(A(c, { id: 'rw', decision: 'declined' }));
    const st = read(c);
    expect(st.milestones.map((m) => m.id)).toEqual(['M1']);
    expect(renderPlan(st, 4000)).not.toContain('optional expansion awaiting');
  });

  // V5-15 #111 #118
  it('a decision is final: a conflicting later decision is refused and an identical one is idempotent', async () => {
    const c = await planned();
    await proposeExpansion(A(c, RW));
    await decideExpansion(A(c, { id: 'rw', decision: 'accepted' }));
    expect(await decideExpansion(A(c, { id: 'rw', decision: 'declined' }))).toEqual({ ok: false, reason: 'already-accepted' });
    expect(await decideExpansion(A(c, { id: 'rw', decision: 'accepted' }))).toEqual({ ok: true, duplicate: true });
    expect(await decideExpansion(A(c, { id: 'nope', decision: 'accepted' }))).toEqual({ ok: false, reason: 'unknown-expansion' });
    expect(read(c).milestones.filter((m) => m.id === 'x-rw')).toHaveLength(1);
  });

  // V5-15 #117 #112
  it('a later plan revision keeps the owner-accepted expansion milestone unless it restates it', async () => {
    const c = await planned();
    await proposeExpansion(A(c, RW));
    await decideExpansion(A(c, { id: 'rw', decision: 'accepted' }));
    await setPlan(A(c, { objective: 'fix rounding in totals (r2)', revision: 2, milestones: [{ id: 'M1', title: 'fix rounding' }, { id: 'M2', title: 'add test' }] }));
    expect(read(c).milestones.map((m) => m.id)).toEqual(['M1', 'M2', 'x-rw']);
  });

  // V5-15 #109 #110
  it('the installed CLI entry records a proposal with its modules and states the accepted scope stays closable', async () => {
    const c = await planned();
    const r = await cli(c, 'plan', 'expansion', 'propose', 'csv', 'add', 'CSV', 'export', '--modules', 'src/export.js,src/cli.js', '--value', 'reporting');
    expect(r.out).toBe('[UKit] mission plan: expansion csv proposed (optional; the accepted scope stays closable).');
    expect(read(c).expansions[0]).toMatchObject({ id: 'csv', title: 'add CSV export', modules: ['src/export.js', 'src/cli.js'], value: 'reporting' });
    const d = await cli(c, 'plan', 'expansion', 'accepted', 'csv');
    expect(d.out).toBe('[UKit] mission plan: expansion csv accepted.');
  });
});
