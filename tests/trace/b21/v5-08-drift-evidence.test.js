// @test-size medium
// b21 lane 2 — V5-08 / V5-10 trace items: candidate drift, invalidation scope, decisions and recovery after drift.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from '../../mission/_wp3-helpers.js';
import { closureCheck } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { evidenceStale } from '../../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import {
  setPlan, setCandidate, addEvidence, readPlan, publishDecision, explainMissing, reconcile, recordDecision,
  startJob, endJob, nextStep, intendMutation, confirmMutation,
} from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { acquireController } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';

afterEach(cleanRoots);
const T0 = 1_800_000_000_000;
const base = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const write = (c, f, t) => { fs.mkdirSync(path.dirname(path.join(c.projectRoot, f)), { recursive: true }); fs.writeFileSync(path.join(c.projectRoot, f), t); };
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
async function record(c, acId, ev) { const g = await loadGraph(c); const ok = g.recordEvidence(acId, ev); const rej = g.lastRejection; await persistGraph(g, c); return { ok, rej }; }
async function reqs(c, texts) {
  const g = await loadGraph(c);
  const out = [];
  for (const [i, text] of texts.entries()) {
    const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
    const rq = g.addRequirement({ promptId: r.prompt.promptId, text });
    const t = g.addTask({ reqIds: [rq.id], title: `impl${i}`, paths: [`src/f${i}.js`] });
    out.push({ rq: rq.id, task: t.id, ac: g.addAc({ taskId: t.id, reqId: rq.id }).id });
  }
  await persistGraph(g, c);
  return out;
}
const TWO = ['Add the export button to the report page.', 'Add the import dialog to the settings page.'];
async function twoVerified() {
  const c = await setup(); write(c, 'src/f0.js', 'a'); write(c, 'src/f1.js', 'b');
  const [a, b] = await reqs(c, TWO);
  await record(c, a.ac, { kind: 'test', ref: 't0', files: ['src/f0.js'] });
  await record(c, b.ac, { kind: 'test', ref: 't1', files: ['src/f1.js'] });
  return { c, a, b };
}
async function shippable(c) {
  await setPlan({ ...base(c), objective: 'ship', milestones: [{ id: 'A', title: 'a' }] });
  await setCandidate({ ...base(c), id: 'cand-1', version: '1.0.0' });
  await addEvidence({ ...base(c), kind: 'release-verify', ref: 'rv1' });
  await addEvidence({ ...base(c), kind: 'review', ref: 'APPROVED' });
}

describe('b21 l2: only invalidated evidence reopens', () => {
  it('[V5-08:153] [V5-08:349] [V5-08:320] a material file change reopens exactly the requirement whose proof covers it; unaffected proof stays usable', async () => {
    const { c, a, b } = await twoVerified();
    expect((await check(c)).verdict).toBe('closable');
    write(c, 'src/f0.js', 'changed');
    const r = await check(c);
    expect(r.stale).toEqual([{ id: a.rq, files: ['src/f0.js'] }]);
    expect(r.verdict).toBe('not-closable');
    expect(r.requirements).toEqual({ total: 2, satisfied: 1 });
    expect(r.unverified.map((x) => x.id)).not.toContain(b.rq);
    // the unaffected requirement's evidence is not stale and still counts
    const g = await loadGraph(c);
    expect(evidenceStale(c.projectRoot, g.state.acs[b.ac].evidence[0])).toBeNull();
    expect(evidenceStale(c.projectRoot, g.state.acs[a.ac].evidence[0])).toEqual({ files: ['src/f0.js'] });
  });

  it('[V5-08:312] [V5-08:360] after a corrective change the affected proof must be re-run on the current content; the old result is not reused', async () => {
    const { c, a, b } = await twoVerified();
    write(c, 'src/f0.js', 'fix-1');
    expect((await check(c)).verdict).toBe('not-closable');
    // replaying the old result after the change is not accepted as fresh proof
    await record(c, a.ac, { kind: 'test', ref: 't0', files: ['src/f0.js'] });
    expect((await check(c)).stale.map((x) => x.id)).toEqual([a.rq]);
    // a real rerun on the current content restores it
    await record(c, a.ac, { kind: 'test', ref: 't0-rerun', files: ['src/f0.js'] });
    expect((await check(c)).verdict).toBe('closable');
    // inputs change again before final integration: re-evaluated, reopens again, only for the affected requirement
    write(c, 'src/f0.js', 'fix-2');
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.stale.map((x) => x.id)).toEqual([a.rq]);
    expect((await loadGraph(c)).state.acs[b.ac].evidence.map((e) => e.ref)).toEqual(['t1']);
  });

  it('[V5-08:158] findings from unchanged evidence are reused across fresh checks without a rerun', async () => {
    const { c, a, b } = await twoVerified();
    const r1 = await check(c);
    const r2 = await check(c); // a fresh evaluation reloads the graph from disk
    expect(r1.verdict).toBe('closable');
    expect(r2).toMatchObject({ verdict: 'closable', requirements: { total: 2, satisfied: 2 } });
    expect(r2.stale).toEqual([]);
    const g = await loadGraph(c);
    expect(g.state.acs[a.ac].evidence).toHaveLength(1);
    expect(g.state.acs[b.ac].evidence).toHaveLength(1);
    // counterfactual: the same evidence on changed content is not reused
    write(c, 'src/f1.js', 'edited');
    expect((await check(c)).stale.map((x) => x.id)).toEqual([b.rq]);
  });

  it('[V5-10:228] a candidate (file) change, a requirement change and an environment change each invalidate a satisfied master', async () => {
    // file / candidate change
    const { c, a } = await twoVerified();
    write(c, 'src/f0.js', 'drift');
    expect((await check(c)).verdict).toBe('not-closable');
    // new requirement
    const c2 = await setup();
    const [x] = await reqs(c2, TWO.slice(0, 1));
    await record(c2, x.ac, { kind: 'test', ref: 't0' });
    expect((await check(c2)).verdict).toBe('closable');
    const [n] = await reqs(c2, ['Add pagination to the report table.']);
    const r2 = await check(c2);
    expect(r2).toMatchObject({ verdict: 'not-closable', requirements: { total: 2, satisfied: 1 } });
    expect(r2.unverified.map((u) => u.id)).toEqual([n.rq]);
    // environment change: proof produced on another platform is stale here
    const c3 = await setup(); write(c3, 'src/f0.js', 'a');
    const [y] = await reqs(c3, TWO.slice(0, 1));
    await record(c3, y.ac, { kind: 'test', ref: 'win-run', files: ['src/f0.js'], env: { platform: process.platform === 'win32' ? 'linux' : 'win32', arch: process.arch } });
    const r3 = await check(c3);
    expect(r3.verdict).toBe('not-closable');
    expect(r3.stale[0]).toMatchObject({ id: y.rq, reason: 'environment-changed' });
    // counterfactual: same environment proof closes
    const c4 = await setup(); write(c4, 'src/f0.js', 'a');
    const [z] = await reqs(c4, TWO.slice(0, 1));
    await record(c4, z.ac, { kind: 'test', ref: 'here', files: ['src/f0.js'], env: { platform: process.platform, arch: process.arch } });
    expect((await check(c4)).verdict).toBe('closable');
    // release candidate change: gates bound to the old candidate no longer qualify
    await shippable(c4);
    expect(publishDecision(readPlan(c4.projectRoot, c4.missionId), { version: '1.0.0' }).decision).toBe('eligible');
    await setCandidate({ ...base(c4), id: 'cand-2', version: '1.0.1' });
    expect(publishDecision(readPlan(c4.projectRoot, c4.missionId), { version: '1.0.1' }).decision).toBe('not-eligible');
    void a;
  });
});

describe('b21 l2: candidate drift, decisions and recovery', () => {
  it('[V5-08:154] a decision names its task, requirement and candidate and becomes stale when the candidate changes', async () => {
    const c = await setup();
    await setPlan({ ...base(c), objective: 'o', milestones: [{ id: 'A', title: 'a' }] });
    await setCandidate({ ...base(c), id: 'cand-1' });
    await recordDecision({ ...base(c), id: 'D1', decision: 'use the existing exporter', taskId: 'T-1', reqId: 'R-1', scope: 'src/export' });
    let d = readPlan(c.projectRoot, c.missionId).decisions.find((x) => x.id === 'D1');
    expect(d).toMatchObject({ taskId: 'T-1', reqId: 'R-1', candidate: 'cand-1', stale: false });
    await setCandidate({ ...base(c), id: 'cand-2' });
    d = readPlan(c.projectRoot, c.missionId).decisions.find((x) => x.id === 'D1');
    expect(d).toMatchObject({ candidate: 'cand-1', stale: true });
  });

  it('[V5-08:159] revising a decision keeps its requirement, task and scope references and records what it revised', async () => {
    const c = await setup();
    await setPlan({ ...base(c), objective: 'o', milestones: [{ id: 'A', title: 'a' }] });
    await recordDecision({ ...base(c), id: 'D1', decision: 'first', taskId: 'T-1', reqId: 'R-1', scope: 'src/export' });
    await recordDecision({ ...base(c), id: 'D1', decision: 'second' });
    const d = readPlan(c.projectRoot, c.missionId).decisions.find((x) => x.id === 'D1');
    expect(d).toMatchObject({ decision: 'second', taskId: 'T-1', reqId: 'R-1', scope: 'src/export', revisedFrom: 'first' });
  });

  it('[V5-08:148] a detected candidate drift yields the exact recovery action; no drift yields none', async () => {
    const c = await setup();
    await shippable(c);
    const st = readPlan(c.projectRoot, c.missionId);
    expect(reconcile(st, { candidate: 'cand-1' })).toEqual({ mismatches: [], actions: [] });
    const r = reconcile(st, { candidate: 'cand-9' });
    expect(r.mismatches).toEqual(['candidate changed (cand-1 -> cand-9)']);
    expect(r.actions).toEqual(['ukit mission plan candidate <id> [version]: evidence and jobs bound to the old candidate become stale; rerun required verification/review']);
  });

  it('[V5-08:357] [V5-08:358] a drifted release names the superseded candidate per missing gate; only proof re-run on the new candidate restores eligibility', async () => {
    const c = await setup();
    await shippable(c);
    await setCandidate({ ...base(c), id: 'cand-2', version: '1.0.1' });
    let st = readPlan(c.projectRoot, c.missionId);
    expect(publishDecision(st, { version: '1.0.1' })).toEqual({ decision: 'not-eligible', missing: ['release-verify', 'review'] });
    expect(explainMissing(st, { version: '1.0.1' })).toEqual([
      'release-verify: bound to superseded candidate cand-1, current is cand-2',
      'review: bound to superseded candidate cand-1, current is cand-2',
    ]);
    // re-adding evidence explicitly bound to the old candidate does not help
    await addEvidence({ ...base(c), kind: 'release-verify', ref: 'rv1-again', candidate: 'cand-1' });
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '1.0.1' }).missing).toContain('release-verify');
    await addEvidence({ ...base(c), kind: 'release-verify', ref: 'rv2' });
    await addEvidence({ ...base(c), kind: 'review', ref: 'APPROVED-2' });
    st = readPlan(c.projectRoot, c.missionId);
    expect(publishDecision(st, { version: '1.0.1' })).toEqual({ decision: 'eligible', missing: [] });
  });

  it('[V5-08:151] in-flight work keeps its original controller and generation after another session takes over', async () => {
    const c = await setup('s1');
    await setPlan({ ...base(c), objective: 'o', milestones: [{ id: 'A', title: 'a' }] });
    const g1 = await acquireController({ ...base(c), sessionKey: 's1', now: Date.now(), ttlMs: 1000 });
    await startJob({ ...base(c), sessionKey: 's1', jobId: 'j1', kind: 'test' });
    await addEvidence({ ...base(c), sessionKey: 's1', kind: 'review', ref: 'r1' });
    // s1's lease expires; s2 takes over with a new generation
    const g2 = await acquireController({ ...base(c), sessionKey: 's2', now: Date.now() + 5000, ttlMs: 60 * 60_000 });
    expect(g2).toMatchObject({ ok: true, tookOver: true, generation: g1.generation + 1 });
    await startJob({ ...base(c), sessionKey: 's2', jobId: 'j2', kind: 'lint' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.jobs.find((j) => j.jobId === 'j1').by).toEqual({ session: 's1', generation: g1.generation });
    expect(st.jobs.find((j) => j.jobId === 'j2').by).toEqual({ session: 's2', generation: g2.generation });
    expect(st.evidence.find((e) => e.ref === 'r1').by).toEqual({ session: 's1', generation: g1.generation });
  });

  it('[V5-08:288] replay/crash windows that cannot pass report the exact wait or recovery status, never success', async () => {
    const c = await setup();
    await setPlan({ ...base(c), objective: 'o', milestones: [{ id: 'A', title: 'a' }] });
    // a receipt without an intent is an explicit error, not a fabricated success
    expect(await confirmMutation({ ...base(c), id: 'ghost', outcome: 'success' })).toEqual({ ok: false, reason: 'unknown-mutation' });
    // an intent without a receipt (crash between effect and ack) must be reconciled first; a second intent is refused
    await intendMutation({ ...base(c), id: 'push', action: 'git push', target: 'origin/main' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toEqual({ kind: 'reconcile-mutation', mutations: [{ id: 'push', action: 'git push', target: 'origin/main' }] });
    expect(await intendMutation({ ...base(c), id: 'push', action: 'git push' })).toEqual({ ok: false, reason: 'unreconciled-intent' });
    await confirmMutation({ ...base(c), id: 'push', outcome: 'absent' });
    // a job whose deadline passed without a result is reported as a timeout to reconcile, with its host id
    await startJob({ ...base(c), jobId: 'j1', kind: 'test', hostId: 'pid-42', now: T0, deadlineMs: 60_000 });
    const st = readPlan(c.projectRoot, c.missionId, { now: T0 + 61_000 });
    expect(st.jobs[0]).toMatchObject({ status: 'timeout', derived: 'deadline-passed' });
    expect(nextStep(st)).toMatchObject({ kind: 'reconcile-job', job: { jobId: 'j1', hostId: 'pid-42', status: 'timeout' } });
    // a conflicting replayed result is kept as provenance, not applied
    await endJob({ ...base(c), jobId: 'j1', outcome: 'failure', ref: 'crash.log' });
    const dup = await endJob({ ...base(c), jobId: 'j1', outcome: 'success', ref: 'late' });
    expect(dup).toMatchObject({ ok: true, duplicate: true, conflict: { recorded: 'failure', received: 'success' } });
    expect(readPlan(c.projectRoot, c.missionId).jobs[0].status).toBe('failure');
  });
});
