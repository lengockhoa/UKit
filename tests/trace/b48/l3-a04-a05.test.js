// @test-size small
// Acceptance cases A04 (one Goal per dispatched task, advanced by nested work) and A05 (another active Goal), read together from the
// two live records: v5-b48-l3-nested.json and v5-b48-l3-journey.json. The command each host really resolves is taken from the
// installed settings file of the shipped template. Cases: 3
import { describe, expect, it } from 'vitest';
import { load, reader, registered } from './_l3-drive.js';

const nested = load('nested').runs.run1; const n = reader(nested); const T = 'S1 sol-review';
const journey = load('journey').runs.run1; const j = reader(journey); const { A, B } = journey.sessions; const B1 = 'B1 second session, distinct task';
const goal = (r, s) => r.kinds('goal.activate').filter((e) => e.sessionKey === s).map((e) => e.data);
const idIn = (r, e, k) => new RegExp(`"${k}":\\s*"?([^",}]+)`).exec(r.text(e))?.[1];

describe('A04 and A05 on the installed host', () => {
  it('V5-02:422 A04 one regular command started one Goal, and the nested worker, test job and review all advanced it', () => {
    expect(n.at(T)).toMatchObject({ mode: 'live', exit: 0 }); expect(n.at(T).prompt).toMatch(/^\/ukit:sol-review /);
    const [g, ...more] = goal(n, nested.sessions.A); expect(more).toEqual([]); const seq = n.kinds('goal.activate')[0].seq;
    for (const k of ['dispatch', 'dispatch.end', 'goal.job', 'goal.job.end', 'goal.work']) { const e = n.kinds(k, T); expect(e.length, k).toBeGreaterThan(0); for (const x of e) { expect(idIn(n, x, 'goalId'), k).toBe(g.goalId); expect(x.seq, k).toBeGreaterThan(seq); } }
    const back = Math.max(...['dispatch.end', 'goal.job.end', 'goal.work'].map((k) => n.kinds(k, T)[0].seq)); expect(n.kinds('ac.update', T)[0].seq).toBeGreaterThan(back); // the acceptance moved only after all three came back
  });
  it('V5-02:422 A05 a distinct task of another session got its own Goal and state while the first Goal kept its scope and identity', () => {
    const [a, ...a2] = goal(j, A); const [b, ...b2] = goal(j, B); expect([a2, b2]).toEqual([[], []]); expect(b.goalId).not.toBe(a.goalId); expect(b.promptId).not.toBe(a.promptId);
    const ids = (s) => new Set(j.kinds('dispatch').filter((e) => e.sessionKey === s).map((e) => idIn(j, e, 'goalId'))); expect(ids(B)).toEqual(new Set([b.goalId])); expect(ids(A)).toEqual(new Set([a.goalId]));
    const t = (s, k) => j.kinds(k).filter((e) => e.sessionKey === s).map((e) => e.ts); expect(Math.min(...t(B, 'dispatch'))).toBeGreaterThan(Math.min(...t(A, 'goal.activate')));
    expect(j.at(B1).exit).toBe(0); expect(j.at('A close').out).toContain('closable (12/12 requirement(s) satisfied)');
  });
  it('V5-02:422 both cases ran the installed package through the commands that the hosts are given', () => {
    for (const [r, l] of [[n, T], [j, B1]]) expect(r.at(l).command).toMatch(/^claude -p /);
    expect(nested.candidate.version).toBe('5.2.84'); expect(journey.ukit).toBe(`ukit ${journey.candidate.version}`);
    for (const [event, tool] of [['UserPromptSubmit', ''], ['PreToolUse', 'Agent'], ['PostToolUse', 'Agent']]) expect(registered(event, tool), event).toMatch(/CLAUDE_PROJECT_DIR.*mission-capture\.mjs/);
  });
});
