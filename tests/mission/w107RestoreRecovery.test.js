// @test-size medium
// V5-01 wave 10 (agent 7): task restore, original lookup and receipt reconciliation after a session change.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed, loadGraph } from './_wp3-helpers.js';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { raw } from '../../template_project/.claude/ukit/runtime/mission/recall.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import {
  setPlan, setCandidate, addEvidence, intendMutation, confirmMutation, readPlan, reconcile, nextStep, setPlanBlocker, startJob, endJob,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { dispatchStart, jobStart } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';

afterEach(cleanRoots);
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const MASTER = 'Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.';

describe('restore after an actual session change', () => {
  // V5-01 #188
  it('an unchanged state is reused: the second restore in the same session is a one-line pointer with the same hash', async () => {
    const c = await setup();
    await feed(c, MASTER);
    const first = await renderRestore({ ...lib(c), sessionKey: 'new-session' });
    expect(first.deduped).toBe(false);
    const second = await renderRestore({ ...lib(c), sessionKey: 'new-session' });
    expect(second).toMatchObject({ deduped: true, hash: first.hash });
    expect(second.text).toContain(`context unchanged since last restore (${first.hash})`);
    expect(second.text.length).toBeLessThan(first.text.length);
    await feed(c, 'Also add pagination to the audit viewer.');
    const third = await renderRestore({ ...lib(c), sessionKey: 'new-session' });
    expect(third.deduped).toBe(false);
    expect(third.hash).not.toBe(first.hash);
  });

  // V5-01 #189
  it('restore keeps explicit requirement ids with their source prompt ids, and the original stays reachable by raw lookup', async () => {
    const c = await setup();
    await feed(c, MASTER);
    await feed(c, 'Update the CSV export on the reports page to use semicolons.');
    const out = (await renderRestore({ ...lib(c), sessionKey: 'fresh' })).text;
    expect(out).toMatch(/- R-1 \(P-1\) \[active\] Add a CSV export/);
    expect(out).toMatch(/- R-2 \(P-1\) \[active\] Add an audit log viewer/);
    expect(out).toMatch(/R-3 \(P-2\)/);
    expect(out).toContain('raw <P- id>');
    expect(raw('P-1', c)).toBe(MASTER);
  });

  // V5-01 #191
  it('evidence keeps the session and controller generation that produced it, distinct from another session', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'A', title: 'build' }] });
    await acquireController({ ...lib(c), sessionKey: 'A', ttlMs: 60000 });
    await addEvidence({ ...lib(c), kind: 'test', ref: 'a.json', sessionKey: 'A' });
    await addEvidence({ ...lib(c), kind: 'test', ref: 'b.json', sessionKey: 'B' });
    await addEvidence({ ...lib(c), kind: 'test', ref: 'c.json' });
    const ev = readPlan(c.projectRoot, c.missionId).evidence;
    expect(ev.find((e) => e.ref === 'a.json').by).toEqual({ session: 'A', generation: 1 });
    expect(ev.find((e) => e.ref === 'b.json')).toBeUndefined(); // B was fenced out by A's lease: its evidence was refused
    expect(ev.find((e) => e.ref === 'c.json').by).toBeUndefined(); // unattributed write stays distinguishable from A's
  });

  // V5-01 #192
  it('an intent without a receipt must be reconciled first: the next step is reconcile-mutation and a replay is refused', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'A', title: 'build' }] });
    expect((await intendMutation({ ...lib(c), id: 'pub-1', action: 'npm publish', target: 'registry' })).ok).toBe(true);
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toEqual({ kind: 'reconcile-mutation', mutations: [{ id: 'pub-1', action: 'npm publish', target: 'registry' }] });
    expect(await intendMutation({ ...lib(c), id: 'pub-1', action: 'npm publish' })).toEqual({ ok: false, reason: 'unreconciled-intent' });
    expect((await confirmMutation({ ...lib(c), id: 'pub-1', outcome: 'success', ref: 'npm view' })).ok).toBe(true);
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).not.toBe('reconcile-mutation');
    expect(await intendMutation({ ...lib(c), id: 'pub-1', action: 'npm publish' })).toEqual({ ok: false, reason: 'already-done' });
  });

  // V5-01 #195
  it('the receipt names the producer that owns the effect, and a conflicting second receipt is refused', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'A', title: 'build' }] });
    await intendMutation({ ...lib(c), id: 'm1', action: 'git push', sessionKey: 'S1' });
    await confirmMutation({ ...lib(c), id: 'm1', outcome: 'success', ref: 'remote', sessionKey: 'S1' });
    const m = readPlan(c.projectRoot, c.missionId).mutations[0];
    expect(m).toMatchObject({ id: 'm1', status: 'success', ref: 'remote' });
    expect(await confirmMutation({ ...lib(c), id: 'm1', outcome: 'success', ref: 'remote' })).toEqual({ ok: true, duplicate: true });
    expect(await confirmMutation({ ...lib(c), id: 'm1', outcome: 'absent' })).toEqual({ ok: false, reason: 'already-success' });
    expect(await confirmMutation({ ...lib(c), id: 'never', outcome: 'success' })).toEqual({ ok: false, reason: 'unknown-mutation' });
  });

  // V5-01 #197
  it('concurrent access is resolved by the controller lease: a second session is refused while the first holds it', async () => {
    const c = await setup();
    expect(await acquireController({ ...lib(c), sessionKey: 'A', ttlMs: 60000 })).toMatchObject({ ok: true, generation: 1 });
    expect(await acquireController({ ...lib(c), sessionKey: 'B', ttlMs: 60000 })).toMatchObject({ ok: false, reason: 'controller-held' });
    const refused = await dispatchStart({ ...lib(c), sessionKey: 'B', toolUseId: 'x', description: 'x' });
    expect(refused).toMatchObject({ ok: false, controllerHeld: true });
    expect((await setPlan({ ...lib(c), objective: 'o', milestones: [], sessionKey: 'B' })).controllerHeld).toBe(true);
  });

  // V5-01 #198
  it('a candidate change invalidates earlier evidence and jobs, and reconcile says what to rerun', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'A', title: 'build' }] });
    await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
    await addEvidence({ ...lib(c), kind: 'test', ref: 't.json', candidate: 'cand-1' });
    await startJob({ ...lib(c), jobId: 'j1', kind: 'verify', candidate: 'cand-1' });
    await endJob({ ...lib(c), jobId: 'j1', outcome: 'success' });
    let st = readPlan(c.projectRoot, c.missionId);
    expect(st.evidence[0].stale).toBe(false);
    expect(st.jobs[0].stale).toBe(false);
    await setCandidate({ ...lib(c), id: 'cand-2', version: '1.0.1' });
    st = readPlan(c.projectRoot, c.missionId);
    expect(st.evidence[0].stale).toBe(true);
    expect(st.jobs[0].stale).toBe(true);
    const r = reconcile(st, { candidate: 'cand-3' });
    expect(r.mismatches[0]).toMatch(/candidate changed \(cand-2 -> cand-3\)/);
    expect(r.actions[0]).toMatch(/rerun required verification\/review/);
  });

  // V5-01 #200
  it('hands a precise outstanding prerequisite to the next caller: the blocked next step names cause and prerequisite', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'A', title: 'build' }] });
    await setPlanBlocker({ ...lib(c), id: 'b1', cause: 'registry login expired', prerequisite: 'owner runs npm login' });
    const n = nextStep(readPlan(c.projectRoot, c.missionId));
    expect(n.kind).toBe('blocked');
    expect(n.blockers[0]).toMatchObject({ id: 'b1', cause: 'registry login expired', prerequisite: 'owner runs npm login' });
    const out = (await renderRestore({ ...lib(c), sessionKey: 'next-session' })).text;
    expect(out).toMatch(/next \(blocked\): blocked: b1 needs owner runs npm login/);
  });

  // V5-01 #194
  it('a restore under a new session still lists the previous session goal and its host-tagged open background job', async () => {
    const c = await setup('codex-A');
    await feed(c, MASTER);
    await dispatchStart({ ...lib(c), sessionKey: 'codex-A', engine: 'codex', toolUseId: 'bg-1', description: 'long run', background: true });
    const out = (await renderRestore({ ...lib(c), sessionKey: 'omp-B' })).text;
    expect(out).toContain('[from a previous session]');
    expect(out).toMatch(/bg-1 \[running, background\]/);
    expect(out).toMatch(/await its result \(do not relaunch\)/);
  });
});
