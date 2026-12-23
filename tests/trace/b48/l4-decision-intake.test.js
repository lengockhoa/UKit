// V5-03 intake, routing and decision input: ordinary prompts through the registered prompt hook of a project made by `ukit install`,
// with a counting stand-in behind the shipped decision adapter seam. The live gateway is in l4-decision-journey.test.js. Cases: 13.
import { beforeAll, describe, expect, it } from 'vitest';
import { drive, expected, misses } from './l4-decision-drive.mjs';

let o; let q; let s; let f;
beforeAll(() => { o = drive('intake', 'settle', 'fallback'); q = o.intake.prompts; s = o.settle; f = o.fallback; }, 420000);
const all = () => Object.values(q);

describe('V5-03 intake and routing', () => {
  it('V5-03:101 an answer is used only when it is a listed option, sure enough and in time; the rules decide otherwise', () => {
    expect(misses(o, expected('settle', 'fallback'))).toEqual([]);
    expect(s.first.accept).toMatchObject({ applied: true, previousValue: 'investigation', appliedValue: 'mutation', eligibility: { inCandidates: true, confidenceAtLeast: 0.8, guard: 'passed' } });
    for (const m of ['down', 'invalid', 'slow']) expect(f[m].accept.appliedValue, m).toBe(f[m].accept.previousValue);
    expect(f.off).toMatchObject({ calls: 0, accept: null, class: 'simple', targets: s.first.targets });
  });
  it('V5-03:121 ordinary prompts get their class, their intent and the Playbook that belongs to it', () => {
    expect(misses(o, expected('intake'))).toEqual([]);
    expect(q.typo).toMatchObject({ class: 'trivial', injected: null, steps: [] }); expect(q.feature.steps.length).toBeGreaterThan(3); expect(q['crash-release'].steps).not.toEqual(q['crash-release-delivery'].steps);
  });
  it('V5-03:126 doubt about what depends on a contract starts with a short plan of checks, a clear request goes to its work', () => {
    expect(q.unsure.injected).toMatch(/investigation/); expect(q.unsure.steps[0]).toMatch(/checkable claim/); expect(q.unsure.steps.length).toBeLessThanOrEqual(6);
    expect(q.feature.injected).toMatch(/feature-implementation/); expect(q.feature.steps[0]).not.toBe(q.unsure.steps[0]);
  });
  it('V5-03:135 what callers of the route rely on is still there: targets, tests, commands and the exit of the hook', () => {
    for (const r of all()) { expect(r.exit.every((x) => x === 0), r.prompt).toBe(true); expect(r.blocked).toBe(false); }
    expect(q['crash-release'].targets).toMatch(/^src\/pay\.js/); expect(q['crash-release'].primaryCommands).toContain('npm test -- test/pay.test.js'); expect(q.feature.primaryCommands[0]).toBe('npm test -- test/cart.test.js');
    expect(f.down.primaryCommands).toEqual(f.back.primaryCommands); expect(f.down.targets).toBe(f.back.targets); expect(f.down.class).toBe(f.back.class);
  });
  it('V5-03:281 the question is made from the present task and lists its options, and the route follows the answer', () => {
    const b = o.intake.batch; expect(b.questions).toHaveLength(1); expect(b.questions[0].candidates).toEqual(['informational', 'mutation', 'investigation', 'review', 'delivery']);
    expect(b.statePacket).toMatchObject({ taskClass: 'simple', execution: { mode: 'find-cause' } }); expect(b.deadlineMs).toBeGreaterThan(0);
    expect([q['crash-release'].playbookId, q['crash-release-delivery'].playbookId]).toEqual(['bug-fix', 'release']);
  });
  it('V5-03:290 the installed prompt hook asks, decides and prints the Playbook', () => {
    expect(o.intake.installMs).toBeGreaterThan(0); expect(q['crash-release']).toMatchObject({ calls: 1, playbookReason: 'accepted-intent' }); expect(q['crash-release'].injected).toMatch(/ukit-playbook id=\W*bug-fix/); expect(q['crash-release'].lines[0]).toMatch(/Route: task=simple/);
  });
  it('V5-03:309 the routed cases cover an applied, a weak, a tied, a missing and a late answer, and a route without a question', () => {
    expect([s.first, s.weak, s.tie, f.down, s.late[0]].map((r) => r.accept.reason)).toEqual([null, 'low-confidence', 'saved-preference', 'unavailable', 'unavailable']);
    expect(all().filter((r) => r.calls === 0).map((r) => r.prompt.split(' ')[0])).toEqual(['Why', 'Explain', 'Plan']); expect(new Set(all().map((r) => r.prompt)).size).toBe(8);
  });
  it('V5-03:314 a repeated request asks nothing and keeps the chosen action, a changed request is asked once again', () => {
    expect([s.first.calls, s.repeat.calls, s.otherSession.calls, s.changed.calls]).toEqual([1, 0, 0, 1]); expect(s.repeat.playbookId).toBe(s.first.playbookId); expect(s.repeat.accept.applied).toBe(true); expect(s.changed.accept).toMatchObject({ applied: true, appliedValue: 'mutation' });
  });
  it('V5-03:325 a request that means two things names both and what they touch, and an unclear one collects evidence first', () => {
    expect(q['two-jobs']).toMatchObject({ playbookId: null, playbookReason: 'ambiguous-route', playbookCandidates: ['bug-fix', 'refactor'], injected: null }); expect(q['two-jobs'].lines.join('\n')).toMatch(/spans several intents/); expect(q['two-jobs'].targets).toMatch(/src\/cart\.js,src\/pay\.js/);
    expect(q.unsure.steps[1]).toMatch(/Gather evidence read-only: index-first/);
  });
  it('V5-03:332 the intake cases reach four Playbooks, a choice of two and no Playbook, each for its own reason', () => {
    const got = Object.fromEntries(Object.entries(q).map(([k, r]) => [k, (r.injected?.match(/id=\W*([a-z-]+)/) || [])[1] ?? (r.playbookCandidates ? 'choice' : 'none')]));
    expect(got).toEqual({ 'crash-release': 'bug-fix', 'crash-release-delivery': 'release', 'why-wrong': 'investigation', 'explain-only': 'none', feature: 'feature-implementation', typo: 'none', unsure: 'investigation', 'two-jobs': 'choice' });
  });
  it('V5-03:115 another session continues with the stored decision, and its receipt says what was decided and why', () => {
    expect(s.otherSession).toMatchObject({ calls: 0, intent: 'mutation', playbookId: 'bug-fix' }); expect(s.otherSession.injected).toMatch(/bug-fix/); const line = o.intake.receipts[1];
    expect(line).toMatch(/route-applied/); expect(line).toMatch(/prev=investigation new=mutation conf=0\.95 model=stub/); expect(line).toMatch(/keys=route\.intent-kind\.v1/); expect(line).toMatch(/^\d{4}-\d\d-\d\dT/);
  });
  it('V5-03:099 the route belongs to the router: weak advice stays a note, late advice is taken by the router, on the next prompt', () => {
    expect(s.weak.intent).toBe(s.weak.accept.previousValue); expect(s.weak.accept).toMatchObject({ applied: false, confidence: 0.55, threshold: 0.8 });
    expect(s.late.map((r) => r.accept?.applied)).toEqual([false, true, true]); expect(s.late[1].calls).toBe(0); expect(s.lateSource).toBe('skill-router'); expect(s.lateCalls).toBe(1);
  });
  it('V5-03:063 a saved preference settles a tie inside its key, a clear answer and a Playbook keep their own scope', () => {
    expect(s.tie).toMatchObject({ intent: 'investigation', accept: { reason: 'saved-preference', appliedValue: 'investigation' } }); expect(s.weak.accept.reason).toBe('low-confidence'); expect(s.first.accept.reason).toBeNull(); expect(q['why-wrong'].playbookId).toBeNull();
  });
});
