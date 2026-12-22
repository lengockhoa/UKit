// @test-size large
// V5-14 who owns the decision and the plan of the INSTALLED package: this tree is packed, installed into an isolated
// prefix/HOME, and two sessions, lead (A, holds the controller lease) and helper (B, another role), drive the installed hooks and CLI.
// The remote model is a local replay gateway. Plan: 7 cases, one heavy fixture in beforeAll, removed in afterAll.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPackedFiles, getSharedDir, PACKAGE_ROOT } from '../../helpers/packageArtifactFixture.mjs';
import { ukit } from '../../../scripts/e2e/v5-guard-installed.mjs';
import { CLEAR, openRecommend, PROMPTS, TIE } from '../../../scripts/e2e/v5-recommend-installed.mjs';

const KEY = 'route.intent-kind.v1';
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const until = async (fn) => { for (let i = 0; i < 600; i += 1) { if (fn()) return; await wait(100); } throw new Error('timed out'); };
let work; let h; const at = {};
beforeAll(async () => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l7-owner-'));
  const [meta] = await getPackedFiles({ dryRun: false, packDestination: work });
  h = await openRecommend({ spec: path.join(work, meta.filename), work });
  const P = h.inst.project; const store = path.join(P, '.ukit', 'storage'); const read = (...f) => fs.readFileSync(path.join(store, ...f), 'utf8');
  const m = (sid, ...a) => { const r = ukit(h.inst, ['mission', ...a, '--session', sid]); return { exit: r.exit, out: r.out }; };
  const mission = () => JSON.parse(read('mission', 'active.json')).activeMissionId;
  const graph = () => { const g = JSON.parse(read('mission', mission(), 'graph.json')); return { reqs: Object.values(g.reqs).map((r) => [r.id, r.text]), tasks: Object.values(g.tasks).map((t) => [t.id, t.reqIds]), acs: Object.values(g.acs).map((a) => [a.id, a.taskId]) }; };
  const cache = () => Object.values(JSON.parse(read('cache', 'accept-decisions.json')).entries);
  const accept = (sid) => { const s = h.route(sid)?.routeSummary; return { intent: s?.intent?.kind ?? null, applied: s?.decisionPlane?.accept?.applied ?? null, reason: s?.decisionPlane?.accept?.reason ?? null }; };
  const plan = () => m('lead', 'plan', 'json').out;

  // A starts the task and takes the lease; every answer below is asked while A holds it
  h.prompt('lead', 'add a status line to src/report.js'); at.lease = m('lead', 'controller', 'acquire');
  h.answer(CLEAR); await h.prime(PROMPTS.clear);
  const g1 = graph();
  h.prompt('lead', PROMPTS.clear); at.clear = accept('lead'); at.clearEntry = cache().find((e) => e.controller?.owner === 'lead')?.controller;
  fs.writeFileSync(path.join(P, 'plan.json'), JSON.stringify({ objective: 'parser', revision: 'r1', releaseGates: ['review'], milestones: [{ id: 'M1', title: 'parser fix', status: 'ready' }, { id: 'M2', title: 'report', status: 'ready' }] }));
  at.planSet = m('lead', 'plan', 'set', 'plan.json'); m('lead', 'plan', 'next', 'run the parser tests');

  // another role: refused as a writer, accepted as a source of a scoped, unverified note
  const frozen = () => JSON.stringify([plan(), read('cache', 'accept-decisions.json'), h.route('lead').routeSummary, graph()]);
  const before = frozen();
  at.refused = [['plan', 'next', 'publish now'], ['plan', 'milestone', 'M1', 'done'], ['plan', 'evidence', 'review', 'mine', 'APPROVED'], ['plan', 'intent', 'publish', 'npm publish', 'x@1.0.0'], ['plan', 'grant', '1.0.0', '--by', 'owner'], ['controller', 'release']].map((a) => ({ a: a.join(' '), ...m('helper', ...a) }));
  fs.writeFileSync(path.join(P, 'note-b.md'), 'src/parser.js throws on undefined input; line 2 is the only caller of split.\n');
  at.note = m('helper', 'handoff-context', 'note-b.md');
  at.untouched = frozen() === before;
  at.readable = m('helper', 'controller', 'status').out;

  // a real tie belongs to the session that was asked
  h.answer(TIE); await h.prime(PROMPTS.tie);
  at.tieAsk = h.prompt('lead', PROMPTS.tie).asks; at.tieId = h.proposal('lead')?.id;
  h.prompt('helper', '2'); m('helper', 'handoff-context', 'note-b.md'); at.tieAfterB = { status: h.proposal('lead').status, selected: h.proposal('lead').selectedOption, ...accept('lead') };
  h.prompt('lead', '2'); at.tieAfterA = { id: h.proposal('lead').id, session: h.proposal('lead').sessionId, selected: h.proposal('lead').selectedOption, ...accept('lead') };

  // requirement and scope references while the preference source, the threshold and the question count change
  const ac = graph().acs[0][0]; const e1 = m('lead', 'verify', ac, 'test', 'node --version', '--run'); at.refs = { g1, verify: e1.exit, before: graph(), detail: m('lead', 'detail', ac).out };
  h.config((c) => { c.decisionPlane.accept.preferences = { [KEY]: 'mutation' }; c.decisionPlane.accept.confidenceThreshold = 0.9; });
  at.refs.configOnly = m('lead', 'detail', ac).out;
  h.config((c) => { delete c.decisionPlane.accept.preferences; delete c.decisionPlane.accept.confidenceThreshold; });
  await h.prime(PROMPTS.changed);
  at.asked = []; const probe = (id) => { at.asked.push([id, h.prompt(id, PROMPTS.changed).asks, accept(id)]); };
  probe('tie-1');
  h.config((c) => { c.decisionPlane.accept.preferences = { [KEY]: 'mutation' }; }); probe('default-2');
  h.config((c) => { delete c.decisionPlane.accept.preferences; }); probe('tie-3');
  h.config((c) => { c.decisionPlane.accept.preferences = { [KEY]: 'mutation' }; c.decisionPlane.accept.confidenceThreshold = 0.95; }); probe('default-4');
  h.config((c) => { delete c.decisionPlane.accept.preferences; delete c.decisionPlane.accept.confidenceThreshold; });
  at.refs.after = graph(); at.refs.detailAfter = m('lead', 'detail', ac).out; at.refs.plan = plan();

  // the lease moves: A's answer is refused, asked again for B, and B continues A's queue
  const calls = h.gatewayCalls(); h.answer({ ...CLEAR, mutation: 0.02, review: 0.95 });
  at.release = m('lead', 'controller', 'release'); at.takeover = m('helper', 'controller', 'acquire');
  h.prompt('third', PROMPTS.clear); at.stale = accept('third');
  await until(() => cache().some((e) => e.controller?.owner === 'helper'));
  at.reasked = h.gatewayCalls() - calls; h.prompt('fourth', PROMPTS.clear); at.fresh = accept('fourth');
  at.restoreB = m('helper', 'restore').out; at.lateA = m('lead', 'plan', 'milestone', 'M1', 'done'); at.doneB = m('helper', 'plan', 'milestone', 'M1', 'done'); at.finalPlan = JSON.parse(m('helper', 'plan', 'json').out);
}, 900_000);
afterAll(async () => {
  h?.close();
  for (const d of [work, await getSharedDir()]) if (d) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
});

describe('installed decision and plan ownership', () => {
  it('V5-14:068 an eligible recommendation is applied under the lease of its owner; another role adds an unverified note only', () => {
    expect(at.lease.exit).toBe(0);
    expect(at.clear).toEqual({ intent: 'mutation', applied: true, reason: null });
    expect(at.clearEntry).toMatchObject({ owner: 'lead', generation: 1 });
    expect(at.note.exit).toBe(0);
    expect(at.note.out).toMatch(/kept as context H-[0-9a-f]+ \(hypothesis\/unverified, source note-b\.md\); it is not evidence/);
    // decision cache, applied route, plan and requirement graph are byte-identical after everything B did
    expect(at.untouched).toBe(true);
  });

  it('V5-14:073 the lease holder owns the plan effect: every plan write of another session is refused by name', () => {
    expect(at.planSet.exit).toBe(0);
    for (const r of at.refused.slice(0, 5)) { expect(r.exit, r.a).toBe(1); expect(r.out, r.a).toContain('refused (controller-held)'); }
    expect(at.refused[5].exit).not.toBe(0); // B cannot release a lease it does not hold
    expect(at.readable).toMatch(/\blead\b/);
  });

  it('V5-14:099 equivalent options stay with the session that was asked; its own reply is the recorded choice', () => {
    expect(at.tieAsk).toBe(1);
    expect(at.tieAfterB).toEqual({ status: 'pending', selected: null, intent: 'investigation', applied: false, reason: 'equivalent-options' });
    expect(at.tieAfterA).toEqual({ id: at.tieId, session: 'lead', selected: 'mutation', intent: 'mutation', applied: true, reason: 'owner-choice' });
  });

  it('V5-14:291 the same request moves between interchangeable default and owner tie when its inputs change', () => {
    const tie = { intent: 'investigation', applied: false, reason: 'equivalent-options' }; const def = { intent: 'mutation', applied: true, reason: 'saved-preference' };
    expect(at.asked).toEqual([['tie-1', 1, tie], ['default-2', 0, def], ['tie-3', 1, tie], ['default-4', 0, def]]);
  });

  it('V5-14:098 V5-14:220 requirement, scope and evidence references survive changes of the default source and question count', () => {
    expect(at.refs.verify).toBe(0);
    expect(at.refs.before.reqs.slice(0, at.refs.g1.reqs.length)).toEqual(at.refs.g1.reqs);
    const n = at.refs.before; // the probes add their own prompt; nothing that existed is renumbered, reworded or rebound
    expect(at.refs.after.reqs.slice(0, n.reqs.length)).toEqual(n.reqs);
    expect(at.refs.after.tasks.slice(0, n.tasks.length)).toEqual(n.tasks);
    expect(at.refs.after.acs.slice(0, n.acs.length)).toEqual(n.acs);
    // changing the source alone changes nothing in the record; the later prompts add scope, so the proof is kept but marked stale
    expect(JSON.parse(at.refs.detail).status).toBe('verified');
    expect(JSON.parse(at.refs.configOnly)).toEqual(JSON.parse(at.refs.detail));
    expect(JSON.parse(at.refs.detailAfter)).toEqual({ ...JSON.parse(at.refs.detail), status: 'stale' });
    expect(JSON.parse(at.refs.detail).evidence.map((e) => e.ref)).toEqual(['node --version']);
    expect(JSON.parse(at.refs.plan)).toMatchObject({ objective: 'parser' });
    expect(at.refs.plan).toContain('run the parser tests');
  });

  it('a changed controller invalidates the earlier answer once: refused, asked again, then the new answer applies', () => {
    expect([at.release.exit, at.takeover.exit]).toEqual([0, 0]);
    expect(at.stale).toEqual({ intent: 'investigation', applied: false, reason: 'controller-changed' });
    expect(at.reasked).toBe(1);
    expect(at.fresh).toEqual({ intent: 'review', applied: true, reason: null });
  });

  it('V5-14:170 state, queue and continuation follow the lease from the installed command to the session that owns it', () => {
    expect(h.inst.root.startsWith(fs.realpathSync(PACKAGE_ROOT) + path.sep)).toBe(false);
    expect(at.restoreB).toContain('run the parser tests'); // the queue written by A reaches B
    expect(at.lateA.exit).toBe(1); expect(at.lateA.out).toContain('refused (controller-held)');
    expect(at.doneB.exit).toBe(0);
    expect(at.finalPlan.milestones.map((x) => [x.id, x.status])).toEqual([['M1', 'done'], ['M2', expect.not.stringMatching(/^done$/)]]);
  });
});
