// V5-15 scope expansion handling and applicable release obligations: optional ideas carry value and evidence,
// stay a separate owner decision, never hold the accepted scope open, and only genuine npm delivery adds gates.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { closureCheck, wantsPublish } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import {
  setPlan, updateMilestone, readPlan, nextStep, renderPlan, proposeExpansion, decideExpansion, recordRelease,
  intendMutation, confirmMutation, addEvidence, setCandidate, recordDecision, publishDecision, explainMissing, guardCommand,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(cleanRoots);
const P = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const read = (c) => readPlan(c.projectRoot, c.missionId);
const check = (c) => closureCheck({ ...P(c), sessionKey: c.sessionKey });
async function req(c, text) {
  const r = await recordPrompt({ ...P(c), sessionKey: c.sessionKey, text });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text });
  const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths: ['src/a.js'] });
  const ac = g.addAc({ taskId: t.id, reqId: rq.id });
  g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#scoped' });
  await persistGraph(g, c);
  return rq;
}
async function fixPlan(c) {
  await setPlan({ ...P(c), objective: 'fix cart total', milestones: [{ id: 'fix', title: 'narrow fix' }] });
}

describe('V5-15 expansion proposals', () => {
  // V5-15 #102
  it('a proposal keeps its user value, evidence, modules and scope condition', async () => {
    const c = await setup();
    await fixPlan(c);
    await proposeExpansion({ ...P(c), id: 'tz', title: 'timezone aware totals', value: 'users in UTC+7 see correct day totals', evidence: 'issue #42 two reports', modules: ['lib/cart.mjs', 'lib/tz.mjs'], scope: 'only if dates cross midnight' });
    expect(read(c).expansions[0]).toMatchObject({ id: 'tz', status: 'proposed', value: 'users in UTC+7 see correct day totals', evidence: 'issue #42 two reports', modules: ['lib/cart.mjs', 'lib/tz.mjs'], scope: 'only if dates cross midnight' });
  });

  // V5-15 #308 #490
  it('the in-scope next step continues while the proposal is shown as a separate optional decision', async () => {
    const c = await setup();
    await fixPlan(c);
    await proposeExpansion({ ...P(c), id: 'tz', title: 'timezone aware totals' });
    const s = read(c);
    expect(nextStep(s)).toMatchObject({ kind: 'milestone', milestone: 'fix' });
    const text = renderPlan(s);
    expect(text).toMatch(/optional expansion awaiting owner decision \(does not hold this scope open\): tz timezone aware totals/);
    expect(s.milestones.map((m) => m.id)).toEqual(['fix']);
  });

  // V5-15 #315 #116
  it('a proposed expansion never holds the plan open and completes nothing until accepted', async () => {
    const c = await setup();
    await fixPlan(c);
    await proposeExpansion({ ...P(c), id: 'tz', title: 'timezone aware totals' });
    await updateMilestone({ ...P(c), id: 'fix', status: 'done' });
    expect(read(c).complete).toBe(true);
    expect(nextStep(read(c)).kind).toBe('complete');
    await decideExpansion({ ...P(c), id: 'tz', decision: 'accepted' });
    const s = read(c);
    expect(s.complete).toBe(false);
    expect(nextStep(s)).toMatchObject({ kind: 'milestone', milestone: 'x-tz' });
  });

  // V5-15 #119 #311
  it('invalid, unknown, repeated and conflicting decisions return typed results', async () => {
    const c = await setup();
    await fixPlan(c);
    expect(await proposeExpansion({ ...P(c), id: 'tz' })).toEqual({ ok: false, reason: 'invalid' });
    expect(await decideExpansion({ ...P(c), id: 'nope', decision: 'accepted' })).toEqual({ ok: false, reason: 'unknown-expansion' });
    await proposeExpansion({ ...P(c), id: 'tz', title: 'timezone aware totals' });
    expect(await decideExpansion({ ...P(c), id: 'tz', decision: 'maybe' })).toEqual({ ok: false, reason: 'invalid' });
    expect((await decideExpansion({ ...P(c), id: 'tz', decision: 'declined' })).ok).toBe(true);
    expect(await decideExpansion({ ...P(c), id: 'tz', decision: 'declined' })).toEqual({ ok: true, duplicate: true });
    expect(await decideExpansion({ ...P(c), id: 'tz', decision: 'accepted' })).toEqual({ ok: false, reason: 'already-declined' });
    expect(read(c).milestones.map((m) => m.id)).toEqual(['fix']);
  });

  // V5-15 #117
  it('without a plan a proposal is refused rather than silently dropped by the fold', async () => {
    const c = await setup();
    expect(await proposeExpansion({ ...P(c), id: 'tz', title: 'x' })).toEqual({ ok: false, reason: 'no-plan' });
  });

  // V5-15 #314 #320
  it('a plan revision keeps an accepted expansion and leaves declined ones out', async () => {
    const c = await setup();
    await fixPlan(c);
    await proposeExpansion({ ...P(c), id: 'tz', title: 'timezone totals' });
    await proposeExpansion({ ...P(c), id: 'rw', title: 'rewrite pricing' });
    await decideExpansion({ ...P(c), id: 'tz', decision: 'accepted' });
    await decideExpansion({ ...P(c), id: 'rw', decision: 'declined' });
    await setPlan({ ...P(c), objective: 'fix cart total r2', milestones: [{ id: 'fix', title: 'narrow fix' }, { id: 'docs', title: 'docs' }] });
    const s = read(c);
    expect(s.milestones.map((m) => m.id)).toEqual(['fix', 'docs', 'x-tz']);
    expect(s.expansions.map((x) => [x.id, x.status])).toEqual([['tz', 'accepted'], ['rw', 'declined']]);
  });

  // V5-15 #115
  it('another session reading the stored plan sees the same pending proposal and next step', async () => {
    const c = await setup();
    await fixPlan(c);
    await proposeExpansion({ ...P(c), id: 'tz', title: 'timezone totals', evidence: 'issue #42' });
    const other = readPlan(c.projectRoot, c.missionId);
    expect(other.expansions[0]).toMatchObject({ id: 'tz', status: 'proposed', evidence: 'issue #42' });
    expect(nextStep(other)).toMatchObject({ kind: 'milestone', milestone: 'fix' });
  });
});

describe('V5-15 CLI path for expansion', () => {
  let root; let lines;
  const run = (...argv) => runMission({ projectRoot: root, argv, log: (l) => lines.push(l) });
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w45-xcli-')); lines = []; process.exitCode = 0; });
  afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); process.exitCode = 0; });

  // V5-15 #313 #316
  it('ukit mission plan expansion propose and decide work through the ordinary CLI', async () => {
    await run('capture', 'Fix the cart total rounding.');
    fs.writeFileSync(path.join(root, 'p.json'), JSON.stringify({ objective: 'fix cart', milestones: [{ id: 'fix', title: 'narrow fix' }] }));
    await run('plan', 'set', 'p.json');
    lines = [];
    await run('plan', 'expansion', 'propose', 'tz', 'timezone', 'totals', '--evidence', 'issue 42', '--modules', 'a.js,b.js', '--value', 'right day');
    expect(lines.join('\n')).toMatch(/expansion tz proposed \(optional; the accepted scope stays closable\)/);
    lines = [];
    await run('plan', 'show');
    expect(lines.join('\n')).toMatch(/optional expansion awaiting owner decision.*tz timezone totals/);
    lines = [];
    await run('plan', 'expansion', 'accepted', 'nope');
    expect(lines.join('\n')).toMatch(/failed \(unknown-expansion\)/);
    expect(process.exitCode).toBe(1);
  });
});

describe('V5-15 applicable release obligations', () => {
  // V5-15 #182 #396
  it('publish obligations apply only to genuine npm delivery wording in English and Vietnamese', () => {
    expect(wantsPublish('implement the flag and publish to npm')).toBe(true);
    expect(wantsPublish('run npm publish after review')).toBe(true);
    expect(wantsPublish('phát hành lên npm sau khi test')).toBe(true);
    expect(wantsPublish('fix the parser, do not publish to npm')).toBe(false);
    expect(wantsPublish('sửa lỗi, không phát hành lên npm')).toBe(false);
    expect(wantsPublish('publish the blog post draft')).toBe(false);
    expect(wantsPublish('update the release notes')).toBe(false);
  });

  // V5-15 #381 #397
  it('a dev-only requirement closes without any release item even when the plan has release gates', async () => {
    const c = await setup();
    await req(c, 'fix the off-by-one in src/a.js');
    await setPlan({ ...P(c), objective: 'fix', milestones: [{ id: 'M1', title: 'fix', status: 'done' }], releaseGates: ['release-verify', 'review', 'release-grant'] });
    const r = await check(c);
    expect(r.release).toBeUndefined();
    expect(r.items).toEqual([]);
    expect(r.verdict).toBe('closable');
  });

  // V5-15 #311 #399
  it('an unreceipted publish intent is reported with its exact reconcile step', async () => {
    const c = await setup();
    await req(c, 'ship it and publish to npm');
    await setPlan({ ...P(c), objective: 'ship', milestones: [{ id: 'M1', title: 'ship' }] });
    await intendMutation({ ...P(c), id: 'pub1', action: 'npm publish', target: 'pkg@2.0.0' });
    const r = await check(c);
    expect(r.release).toEqual({ code: 'release-receipt-missing', requirement: expect.any(String), unreceipted: 'pub1' });
    expect(r.items.join('\n')).toMatch(/publish intent pub1 is unreceipted .*run ukit mission plan receipt pub1 success\|absent before any retry/);
  });

  // V5-15 #225
  it('a failed publish receipt does not count as released and the requirement stays open', async () => {
    const c = await setup();
    await req(c, 'publish to npm');
    await setPlan({ ...P(c), objective: 'ship', milestones: [{ id: 'M1', title: 'ship' }] });
    await intendMutation({ ...P(c), id: 'pub', action: 'npm publish', target: 'pkg@2.0.0' });
    await confirmMutation({ ...P(c), id: 'pub', outcome: 'failure', ref: 'E403' });
    const r = await check(c);
    expect(r.release.code).toBe('release-receipt-missing');
    expect(r.verdict).toBe('not-closable');
    expect(read(c).mutations[0]).toMatchObject({ status: 'failure', ref: 'E403' });
  });

  // V5-15 #163
  it('a missing release grant is a formal gap while a recorded preference decision is not a gate', async () => {
    const c = await setup();
    await setPlan({ ...P(c), objective: 'ship', milestones: [{ id: 'M1', title: 'ship' }], releaseGates: ['release-verify', 'release-grant'] });
    await setCandidate({ ...P(c), id: 'k1', version: '2.0.0' });
    await addEvidence({ ...P(c), kind: 'release-verify', ref: 'rv', candidate: 'k1' });
    await recordDecision({ ...P(c), id: 'style', decision: 'prefer named exports', scope: 'engineering preference' });
    const s = read(c);
    expect(publishDecision(s, { version: '2.0.0' }).missing).toEqual(['release-grant']);
    expect(explainMissing(s, { version: '2.0.0' })).toEqual(['release-grant: none recorded']);
  });

  // V5-15 #166
  it('publish stays refused by the guard until the grant for that version exists', async () => {
    const c = await setup();
    await setPlan({ ...P(c), objective: 'ship', milestones: [{ id: 'M1', title: 'ship' }], releaseGates: ['release-grant'] });
    await setCandidate({ ...P(c), id: 'k1', version: '2.0.0' });
    expect(guardCommand('npm publish', { st: read(c) })).toMatchObject({ allowed: false, missing: ['release-grant'] });
    await addEvidence({ ...P(c), kind: 'release-grant', ref: 'publish@1.9.0', candidate: 'k1' });
    expect(guardCommand('npm publish', { st: read(c) }).allowed).toBe(false);
    await addEvidence({ ...P(c), kind: 'release-grant', ref: 'publish@2.0.0', candidate: 'k1' });
    expect(guardCommand('npm publish', { st: read(c) })).toEqual({ allowed: true, kind: 'publish' });
  });

  // V5-15 #392
  it('a recorded verified release is never republished and older verified releases stay', async () => {
    const c = await setup();
    await setPlan({ ...P(c), objective: 'ship', milestones: [{ id: 'M1', title: 'ship' }] });
    await recordRelease({ ...P(c), version: '1.0.0', verifiedRef: 'pp-1.json' });
    await recordRelease({ ...P(c), version: '1.1.0' });
    const s = read(c);
    expect(publishDecision(s, { version: '1.0.0' }).decision).toBe('already-published');
    expect(publishDecision(s, { version: '1.1.0' })).toEqual({ decision: 'published-unverified', missing: ['post-publish-verify'] });
    expect(s.releases.map((r) => [r.version, r.verifiedRef])).toEqual([['1.0.0', 'pp-1.json'], ['1.1.0', '']]);
  });
});
