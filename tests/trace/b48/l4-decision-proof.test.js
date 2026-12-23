// V5-03 authority and proof: choice, preference and permission stay apart, and only a recorded passing run closes a requirement.
// Installed project, registered hook commands, installed `ukit mission` commands. Cases: 15.
import { beforeAll, describe, expect, it } from 'vitest';
import { project } from '../../../scripts/e2e/lib/decision-scenarios.mjs';
import { drive, expected, misses } from './l4-decision-drive.mjs';

let a; let p; let s; let h;
/** A host without hooks (Codex): the same owner orders arrive only through the installed command. */
function hostWithoutHooks(w) {
  const q = project(w, 'nohooks'); const m = (...x) => { const r = q.mission('codex-1', ...x); return { exit: r.exit, out: r.out }; };
  return { work: m('capture', 'Fix the crash in src/cart.js'), before: m('guard', 'npm publish'), stop: m('capture', 'STOP. Do nothing more.'), stopped: m('guard', 'npm publish'), question: m('capture', 'what is the status?'), still: m('guard', 'npm publish'), resume: m('capture', 'continue: fix src/cart.js'), after: m('guard', 'npm publish') };
}
beforeAll(() => { const o = drive('authority', 'proof', 'settle', hostWithoutHooks); a = o.authority; p = o.proof; s = o.settle; h = o.hostWithoutHooks; }, 600000);
const verdicts = () => [p.open, p.afterRefusals, p.dependentOpen, p.both, p.moved, p.again].map((x) => x.verdict);

describe('V5-03 authority', () => {
  it('V5-03:061 owner order, default and repository gate each have their own effect', () => {
    expect(misses({ authority: a, proof: p }, expected('authority', 'proof'))).toEqual([]);
    expect(a.stopGuard.out).toMatch(/owner STOP is in effect/); expect(a.noProof.out).toMatch(/missing: test, release-grant/); expect(s.tie.accept.reason).toBe('saved-preference');
  });
  it('V5-03:068 the stop belongs to the owner: another session sees it and no tool, worker or decision lifts it', () => {
    expect(a.otherSession).toMatch(/owner STOP in P-2: wait for a new owner prompt/); expect(a.stopped).toEqual({ edit: true, bash: true, read: true, agent: true }); expect(a.stopCalls).toBe(0); expect(a.resumed).toEqual(a.free);
  });
  it('V5-03:069 the proof of a run, the owner order and the decision are recorded apart, each with its source', () => {
    for (const e of p.evidence) { expect(e.runBound).toMatchObject({ exitCode: 0, via: 'run' }); expect(e.producer.session).toMatch(/^[0-9a-f]{12}$/); expect(e.candidate.head).toMatch(/^[0-9a-f]{40}$/); }
    expect(a.ask.accept).toMatchObject({ observedModel: 'stub', eligibility: { source: 'model' } }); expect(a.events.map((e) => e.kind)).toEqual(expect.arrayContaining(['goal.stop', 'goal.resume']));
  });
  it('V5-03:072 a host without hooks gets the same stop, question and resume behaviour through the command', () => {
    expect([h.work, h.stop, h.question, h.resume].map((r) => r.exit)).toEqual([0, 0, 0, 0]); expect([h.before, h.stopped, h.still, h.after].map((r) => /owner STOP is in effect/.test(r.out))).toEqual([false, true, true, false]);
  });
  it('V5-03:078 a refusal names what is missing, one item less after each step', () => {
    expect([a.noProof, a.noGrant, a.granted].map((r) => (r.out.match(/missing: ([^)]*)/) || [])[1] ?? null)).toEqual(['test, release-grant', 'release-grant', null]); expect(p.moved.items).toEqual(['R-2: stale evidence (src/cart.js)']);
  });
  it('V5-03:190 a decision answer opens no gate: the accepted intent to release still needs the proof and the grant', () => {
    expect(a.ask).toMatchObject({ intent: 'delivery', playbookId: 'release', accept: { applied: true } }); expect(a.noProof.exit).toBe(1); expect(a.noGrant.exit).toBe(1); expect(a.granted.exit).toBe(0);
  });
  it('V5-03:195 the installed permission hook stops the tool, the installed guard stops the publish command', () => {
    expect(a.stopped.bash && a.stopped.edit).toBe(true); expect(a.free).toEqual({ edit: false, bash: false, read: false, agent: false }); expect(a.stopGuard).toMatchObject({ command: 'ukit mission guard npm publish', exit: 1 });
  });
  it('V5-03:226 the grant is for one candidate and the stop holds until the owner speaks', () => {
    expect(a.nextCandidate.exit).toBe(1); expect(a.nextCandidate.out).toMatch(/missing: test, release-grant/); expect(a.stopGuard.out).toMatch(/until the owner explicitly resumes/);
  });
  it('V5-03:228 a changed file, a new candidate and a changed request each invalidate what rested on them', () => {
    expect(p.moved.stale).toEqual([{ id: 'R-2', files: ['src/cart.js'] }]); expect(p.reuse.exit).toBe(1); expect(a.nextCandidate.exit).toBe(1); expect([s.repeat.calls, s.changed.calls]).toEqual([0, 1]);
  });
  it('V5-03:272 the drives write only in the project made for them: every changed file is one of its own', () => {
    expect(p.evidence.flatMap((e) => e.files)).toEqual(expect.arrayContaining(['src/cart.js', 'src/pay.js'])); expect(p.evidence.flatMap((e) => e.files).every((f) => /^src\/(cart|pay)\.js$/.test(f))).toBe(true); expect(p.failing.out).toMatch(/exited 1/);
  });
  it('V5-03:279 each half of the precedence is seen failing alone: proof without grant, grant without proof, stop with both', () => {
    expect(a.noGrant.out).toMatch(/missing: release-grant\)/); expect(a.nextCandidate.out).toMatch(/missing: test, release-grant\)/); expect(a.stopGuard.out).not.toMatch(/missing:/); expect(a.stopGuard.exit).toBe(1);
  });
  it('V5-03:393 publish, tools and preference stay inside their limits while ordinary work is free', () => {
    expect(a.free.edit || a.free.bash || a.free.read || a.free.agent).toBe(false); expect(s.weak.accept).toMatchObject({ applied: false, reason: 'low-confidence' }); expect(a.granted.out).toMatch(/no STOP, gates met/);
  });
  it('V5-03:395 one requirement is closed by its own run and the other stays open with its reason', () => {
    expect(p.dependentOpen).toMatchObject({ items: ['R-2: no verified AC evidence'], requirements: { total: 2, satisfied: 1 } }); expect(p.pass.out).toMatch(/verified AC-1 by test node --test test\/pay\.test\.js/); expect(p.dependent.out).toMatch(/verified AC-2/);
  });
  it('V5-03:430 the dependent of a change is checked again on the result before the task is closable', () => {
    expect(verdicts()).toEqual(['not-closable', 'not-closable', 'not-closable', 'closable', 'not-closable', 'closable']); expect(p.recheck).toMatchObject({ exit: 0 }); expect(p.evidence.at(-1).candidate.dirtySha).not.toBe(p.evidence.at(-2).candidate.dirtySha);
  });
  it('V5-03:433 a log, a plan, a prediction and a failed run are each refused as proof', () => {
    for (const r of [p.log, p.plan, p.prediction]) { expect(r.exit).toBe(1); expect(r.out).toMatch(/refused: no passing run of/); }
    expect(p.failing.out).toMatch(/no evidence recorded/); expect(p.afterRefusals.requirements).toEqual({ total: 2, satisfied: 0 });
  });
});
