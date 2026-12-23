// @test-size large
// V5-14: when an accepted decision still counts and when it is reassessed, in the INSTALLED package. This tree is packed and
// installed; its own hook commands and mission CLI are driven, the remote model is a local replay gateway.
// Stored 5.2.83 state is real: docs/release/evidence/v5-b48-l7-stored-state-5.2.83.json (see its `source`).
// Plan: 5 cases, one heavy fixture in beforeAll, removed in afterAll.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPackedFiles, getSharedDir, PACKAGE_ROOT } from '../../helpers/packageArtifactFixture.mjs';
import { ukit } from '../../../scripts/e2e/v5-guard-installed.mjs';
import { CLEAR, openRecommend, PROMPTS, TIE } from '../../../scripts/e2e/v5-recommend-installed.mjs';

const old = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'docs/release/evidence/v5-b48-l7-stored-state-5.2.83.json'), 'utf8'));
const KEY = 'route.intent-kind.v1'; let work; let h; let P; const at = {};
const file = (rel) => path.join(P, '.ukit/storage', rel); const cacheFile = () => file('cache/accept-decisions.json');
const entries = () => JSON.parse(fs.readFileSync(cacheFile(), 'utf8')).entries;
const m = (...a) => ukit(h.inst, ['mission', ...a, '--session', 'keeper']);
const look = (sid, r) => { const s = h.route(sid)?.routeSummary; const p = h.proposal(sid); return { asks: r.asks, intent: s?.intent?.kind, reason: s?.decisionPlane?.accept?.reason ?? null, applied: s?.decisionPlane?.accept?.applied ?? null, proposal: p && { id: p.id, status: p.status, selected: p.selectedOption, options: p.options.map((o) => o.id) }, calls: h.gatewayCalls() }; };
const step = (sid, text) => look(sid, h.prompt(sid, text));
/** The answer may land in the detached pass on a loaded machine: wait until the store holds one the predicate accepts. */
const settled = async (sid, text, ok) => { h.prompt(sid, text); for (let i = 0; i < 600; i += 1) { if (ok(Object.values(entries()))) return; await new Promise((r) => { setTimeout(r, 100); }); } throw new Error('no fresh answer'); };
const LAST = (l) => l.at(-1);

beforeAll(async () => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l7-reassess-'));
  const [meta] = await getPackedFiles({ dryRun: false, packDestination: work });
  h = await openRecommend({ spec: path.join(work, meta.filename), work }); P = h.inst.project;

  // stored 5.2.83 records first: nothing of this version has written there yet
  for (const [rel, body] of Object.entries(old.files)) { fs.mkdirSync(path.dirname(file(rel)), { recursive: true }); fs.writeFileSync(file(rel), body); }
  h.config((c) => { c.decisionPlane.accept = old.accept; }); h.answer(TIE);
  at.oldClear = step('old-clear', PROMPTS.clear); at.oldPref = step('old-pref', PROMPTS.tie);
  h.config((c) => { c.decisionPlane.accept = { ...old.accept, preferences: {} }; });
  at.oldTie = step('old-tie', PROMPTS.tie); at.oldReply = step('old-tie', '2');
  at.oldInstall = ukit(h.inst, ['install']).exit; at.oldAccept = h.readConfig().decisionPlane.accept;
  at.tsv = h.receipts(); h.config((c) => { delete c.decisionPlane.accept.confidenceThreshold; });

  // an answer that stays valid, then a task owned by another controller, then more handled options
  const text = `${PROMPTS.tie} for guests`; await h.prime(text);
  at.first = step('asked', text); at.again = step('again', text);
  m('controller', 'acquire'); const owned = `${PROMPTS.tie} for staff`; await settled('own-1', owned, (l) => LAST(l).controller?.owner === 'keeper');
  at.held = step('own-2', owned); at.heldAgain = step('own-3', owned);
  ukit(h.inst, ['mission', 'controller', 'release', '--session', 'keeper']); ukit(h.inst, ['mission', 'controller', 'acquire', '--session', 'other']);
  at.beforeCaller = h.gatewayCalls(); await settled('own-4', owned, (l) => LAST(l).controller?.owner === 'other'); at.otherCaller = step('own-5', owned);
  ukit(h.inst, ['mission', 'controller', 'release', '--session', 'other']);

  const resolver = path.join(P, '.claude/ukit/index/route-resolver.mjs'); const source = fs.readFileSync(resolver, 'utf8');
  const wider = source.replace("candidates: ['informational', 'mutation', 'investigation', 'review', 'delivery'],", "candidates: ['informational', 'mutation', 'investigation', 'review', 'delivery', 'explain'],");
  at.edited = wider !== source; fs.writeFileSync(resolver, wider); at.question = LAST(Object.values(entries())).question;
  at.beforeWider = h.gatewayCalls(); await settled('wide-1', text, (l) => LAST(l).question !== at.question);
  at.lateReply = step('asked', '2'); at.wider = step('wide-2', text); at.widerReply = step('wide-2', '2');
}, 900_000);
afterAll(async () => { h?.close(); for (const d of [work, await getSharedDir()]) if (d) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10 }); });

describe('installed decisions: reuse and reassessment', () => {
  it('V5-14:051 a decision is asked again when its options, its controlling caller or its owner authority change, and only then', () => {
    expect(at.again).toMatchObject({ calls: at.first.calls, reason: 'equivalent-options' }); // nothing changed: the stored answer counts
    expect(at.edited).toBe(true); expect(at.wider.calls).toBeGreaterThan(at.beforeWider); // supported behavior
    expect(at.heldAgain.calls).toBe(at.held.calls); expect(at.otherCaller.calls).toBeGreaterThan(at.beforeCaller); // affected caller
    // owner authority: the grant of one version and channel does not stretch to the next one
    fs.writeFileSync(path.join(P, 'plan-input.json'), JSON.stringify({ objective: 'publish', revision: 'r1', releaseGates: ['release-grant'], milestones: [{ id: 'M1', title: 'publish', status: 'ready' }] }));
    const guard = (cmd) => { const r = m('guard', cmd); return [r.exit, /release-grant/.test(r.out)]; }; const plan = (...a) => { const r = m('plan', ...a); expect(r.exit, r.out).toBe(0); };
    m('capture', 'publish guard-demo'); plan('set', 'plan-input.json'); plan('candidate', 'c'.repeat(40), '1.0.1'); plan('grant', '1.0.1', '--by', 'owner');
    expect(guard('npm publish')).toEqual([0, false]); expect(guard('npm publish --tag next')).toEqual([1, true]);
    plan('candidate', 'c'.repeat(40), '1.0.2'); expect(guard('npm publish')).toEqual([1, true]);
  });

  it('V5-14:112 a short reply settles only the choice that was shown; wider options are offered again before they count', () => {
    expect(at.first).toMatchObject({ asks: 1, proposal: { status: 'pending', options: ['investigation', 'mutation'] } });
    expect(at.lateReply).toMatchObject({ intent: 'investigation', applied: false }); // "2" was the reply to the old question
    expect(at.wider).toMatchObject({ asks: 1, proposal: { status: 'pending' } }); expect(at.wider.proposal.id).not.toBe(at.first.proposal.id);
    expect(at.widerReply).toMatchObject({ asks: 0, intent: 'mutation', reason: 'owner-choice', applied: true });
  });

  it('V5-14:208 stored 5.2.83 answers, receipts and settings are still read; the reply it ignored can now settle its tie', () => {
    expect(old.version).toBe('5.2.83'); for (const e of Object.values(JSON.parse(old.files['cache/accept-decisions.json']).entries)) expect(e).not.toHaveProperty('question');
    expect(at.oldClear).toMatchObject({ asks: 0, intent: 'mutation', applied: true, calls: 0 });
    expect(at.oldPref).toMatchObject({ asks: 0, intent: 'mutation', reason: 'saved-preference', calls: 0 });
    expect(at.oldTie).toMatchObject({ asks: 1, reason: 'equivalent-options', calls: 0 }); expect(at.oldReply).toMatchObject({ intent: 'mutation', reason: 'owner-choice', calls: 0 });
    // generated copies are installed again over it: the owner settings stay, the old receipts stay in front of the new ones
    expect(at.oldInstall).toBe(0); expect(at.oldAccept).toEqual({ ...old.accept, preferences: {} });
    const before = old.files['decisions.tsv'].split('\n').filter((l) => /accept-applied|choice-offered/.test(l));
    expect(before).toHaveLength(2); expect(at.tsv.slice(0, 2)).toEqual(before); expect(at.tsv.length).toBeGreaterThan(2);
  });

  it('V5-14:201 decision time and owner interactions are read from the recorded events, against the expected effect', () => {
    // expected effect: a clear or saved decision costs the owner nothing; a tie costs one question and one reply
    const rec = JSON.parse(fs.readFileSync(file('confirmations/old-tie.json'), 'utf8')); const rows = at.tsv.slice(2).map((l) => l.split('\t'));
    expect(rows.map((r) => r.at(-1).split(' ')[0])).toEqual(['accept-applied', 'accept-applied', 'choice-offered', 'accept-applied']);
    const [offered, chosen] = rows.slice(2).map((r) => Date.parse(r[0]));
    expect(rows[3].join(' ')).toContain('reason=owner-choice'); expect(rec.createdAt).toBeLessThan(rec.resolvedAt);
    // both records describe the same decision: question recorded, answered, then applied
    expect(chosen - offered).toBeGreaterThan(0); expect(Math.abs((rec.resolvedAt - rec.createdAt) - (chosen - offered))).toBeLessThan(30_000);
    expect([at.oldClear, at.oldPref, at.oldTie, at.oldReply].map((r) => r.asks)).toEqual([0, 0, 1, 0]);
    expect(fs.existsSync(file('confirmations/old-clear.json'))).toBe(false); expect(fs.existsSync(file('confirmations/old-pref.json'))).toBe(false);
  });

  it('V5-14:215 scope, performance and evidence decisions each stop counting when the input they were bound to changes', () => {
    ukit(h.inst, ['mission', 'controller', 'release', '--session', 'keeper']); fs.rmSync(file('mission'), { recursive: true, force: true });
    const ok = (...a) => { const r = m(...a); expect(r.exit, r.out).toBe(0); return r.out; };
    ok('capture', 'fix the slow login in src/login.js'); const id = JSON.parse(fs.readFileSync(file('mission/active.json'), 'utf8')).activeMissionId;
    const graph = () => JSON.parse(fs.readFileSync(file(`mission/${id}/graph.json`), 'utf8')); const [task] = Object.values(graph().tasks); const [req] = task.reqIds;
    ok('plan', 'set', 'plan-input.json');
    ok('plan', 'decision', 'scope', 'only src/login.js changes', '--task', task.id); ok('plan', 'decision', 'evidence', 'the login test is enough', '--req', req);
    ok('plan', 'candidate', 'a'.repeat(40), '1.0.1'); ok('plan', 'decision', 'performance', 'measured: no extra cache');
    const stale = () => { const out = m('close-check', '--json').out; return Object.fromEntries((JSON.parse(out.slice(out.indexOf('{'))).staleDecisions ?? []).map((d) => [d.id, d.reasons])); };
    expect(stale()).toEqual({});
    ok('plan', 'candidate', 'b'.repeat(40), '1.0.1'); expect(stale()).toEqual({ performance: ['candidate-changed'] });
    ok('plan', 'decision', 'performance', 'measured again on the new candidate'); expect(stale()).toEqual({});
    // owner steering of the same task reopens the scope decision only; withdrawing the requirement reopens the evidence decision
    ok('capture', 'fix the slow login in src/login.js for guests only'); expect(stale()).toEqual({ scope: ['task-revised'] });
    const g = path.join(P, '.claude/ukit/runtime/mission/graph.mjs');
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', `const m = await import(${JSON.stringify(pathToFileURL(g).href)}); await m.mutateGraph({ projectRoot: ${JSON.stringify(P)}, missionId: '${id}' }, (x) => x.cancelRequirement('${req}', 'owner withdrew it'));`], { cwd: P, env: h.inst.env, encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0); expect(stale().evidence).toEqual(['requirement-not-live']); expect(stale()).not.toHaveProperty('performance');
  });
});
