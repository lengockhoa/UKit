// @test-size medium
// Wave 9 (N=7) V5-10: receipt provenance and replay uncertainty. A side-effect intent names its candidate, attempt and
// producing session/controller; racing intents or receipts for one effect collapse to exactly one; a receipt keeps its own
// producer; the open (unreceipted) state stays visible with its exact prerequisite through closure, reconcile and resume.
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { appendEvent, readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import {
  setPlan, setCandidate, intendMutation, confirmMutation, readPlan, nextStep, reconcile, _planFoldFile,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });
const A = (c, x = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...x });
const mut = (c, id) => readPlan(c.projectRoot, c.missionId).mutations.find((m) => m.id === id);
const events = (c, kind) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === kind);
const cli = async (c, argv) => { const lines = []; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return lines.join('\n'); };

async function planned(c, cand = 'cand-1') {
  await setPlan(A(c, { objective: 'Ship the exporter', milestones: [{ id: 'M1', title: 'ship' }] }));
  await setCandidate(A(c, { id: cand, version: '1.0.0' }));
}
async function publishReq(c, text = 'Implement the CSV export and publish it to npm.') {
  const r = await recordPrompt({ ...A(c), sessionKey: c.sessionKey, text });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text });
  const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths: ['src/a'] });
  const ac = g.addAc({ taskId: t.id, reqId: rq.id });
  g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#1' });
  await persistGraph(g, c);
  return rq;
}

describe('an intent records its trigger, inputs, candidate and producer', () => {
  // V5-10 #91
  // V5-10 #276
  it('the intent event keeps action, target, head, attempt, candidate and the controller session; the call returns the attempt', async () => {
    const c = await setup('s1');
    await planned(c);
    const lease = await acquireController(A(c, { sessionKey: 's1' }));
    const r = await intendMutation(A(c, { id: 'pub-1', action: 'npm publish', target: 'registry@1.0.0', head: 'a'.repeat(40), sessionKey: 's1' }));
    expect(r).toEqual({ ok: true, reason: undefined, attempt: 1 });
    expect(events(c, 'mutation.intent')[0].data).toEqual({ id: 'pub-1', action: 'npm publish', target: 'registry@1.0.0', head: 'a'.repeat(40), attempt: 1, candidate: 'cand-1', by: { session: 's1', generation: lease.generation } });
    expect(mut(c, 'pub-1')).toMatchObject({ status: 'unknown', candidate: 'cand-1', attempt: 1, by: { session: 's1', generation: lease.generation } });
  });

  // V5-10 #90
  // V5-10 #100
  it('the receipt keeps its own producer beside the intent producer, so the controller that observed the result stays distinct', async () => {
    const c = await setup('s1');
    await planned(c);
    await intendMutation(A(c, { id: 'tag-1', action: 'git tag v1.0.0', sessionKey: 's1' }));
    // the lease is taken by a second session after the intent; only that session may now record the receipt
    const lease = await acquireController(A(c, { sessionKey: 's2' }));
    expect(await confirmMutation(A(c, { id: 'tag-1', outcome: 'success', ref: 'git tag -l v1.0.0', sessionKey: 's1' }))).toMatchObject({ ok: false, reason: 'controller-held' });
    expect((await confirmMutation(A(c, { id: 'tag-1', outcome: 'success', ref: 'git tag -l v1.0.0', sessionKey: 's2' }))).ok).toBe(true);
    const m = mut(c, 'tag-1');
    expect(m.by).toEqual({ session: 's1' });
    expect(m.receiptBy).toEqual({ session: 's2', generation: lease.generation });
    expect(m).toMatchObject({ status: 'success', ref: 'git tag -l v1.0.0' });
  });
});

describe('concurrent access to one effect', () => {
  // V5-10 #197
  it('two racing intents for the same publish record exactly one intent; the loser is refused as unreconciled', async () => {
    const c = await setup('s1');
    await planned(c);
    const rs = await Promise.all([
      intendMutation(A(c, { id: 'pub-1', action: 'npm publish', target: 'registry@1.0.0' })),
      intendMutation(A(c, { id: 'pub-1', action: 'npm publish', target: 'registry@1.0.0' })),
    ]);
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    expect(rs.filter((r) => !r.ok)).toEqual([{ ok: false, reason: 'unreconciled-intent' }]);
    expect(events(c, 'mutation.intent')).toHaveLength(1);
  });

  // V5-10 #268
  it('two racing receipts with different outcomes: exactly one is accepted once, the other is refused against the settled status', async () => {
    const c = await setup('s1');
    await planned(c);
    await intendMutation(A(c, { id: 'pub-1', action: 'npm publish' }));
    const rs = await Promise.all([
      confirmMutation(A(c, { id: 'pub-1', outcome: 'success', ref: 'npm view 1.0.0' })),
      confirmMutation(A(c, { id: 'pub-1', outcome: 'absent', ref: 'npm view: 404' })),
    ]);
    expect(events(c, 'mutation.receipt')).toHaveLength(1);
    const settled = mut(c, 'pub-1').status;
    expect(['success', 'absent']).toContain(settled);
    const loser = settled === 'success' ? rs[1] : rs[0];
    expect(loser).toEqual({ ok: false, reason: `already-${settled}` });
  });

  // V5-10 #88
  it('a retry after a failed effect is a new attempt with its own intent and receipt; existing refusals keep their reasons', async () => {
    const c = await setup('s1');
    await planned(c);
    expect(await confirmMutation(A(c, { id: 'ghost', outcome: 'success' }))).toEqual({ ok: false, reason: 'unknown-mutation' });
    expect(await confirmMutation(A(c, { id: 'ghost', outcome: 'maybe' }))).toEqual({ ok: false, reason: 'invalid' });
    expect(await intendMutation(A(c, { id: 'c1' }))).toEqual({ ok: false, reason: 'invalid' });
    await intendMutation(A(c, { id: 'c1', action: 'git commit' }));
    await confirmMutation(A(c, { id: 'c1', outcome: 'failure', ref: 'hook rejected' }));
    const again = await intendMutation(A(c, { id: 'c1', action: 'git commit' }));
    expect(again).toMatchObject({ ok: true, attempt: 2 });
    expect((await confirmMutation(A(c, { id: 'c1', outcome: 'success', ref: 'abc123' }))).ok).toBe(true);
    expect(mut(c, 'c1')).toMatchObject({ status: 'success', attempt: 2, ref: 'abc123' });
    expect(await intendMutation(A(c, { id: 'c1', action: 'git commit' }))).toEqual({ ok: false, reason: 'already-done' });
    expect(events(c, 'mutation.receipt')).toHaveLength(2);
  });
});

describe('candidate binding and the open state', () => {
  // V5-10 #93
  it('an unreceipted intent made on a superseded candidate is flagged by reconcile for reassessment', async () => {
    const c = await setup('s1');
    await planned(c, 'cand-1');
    await intendMutation(A(c, { id: 'pub-1', action: 'npm publish', target: 'registry@1.0.0' }));
    expect(reconcile(readPlan(c.projectRoot, c.missionId)).mismatches[0]).not.toContain('superseded');
    await setCandidate(A(c, { id: 'cand-2', version: '1.0.1' }));
    const rec = reconcile(readPlan(c.projectRoot, c.missionId));
    expect(rec.mismatches[0]).toContain('mutation pub-1 (npm publish) has an intent but no receipt; intent made on superseded candidate cand-1 (current cand-2): reassess before relying on it');
    expect(rec.actions[0]).toBe('check registry@1.0.0 for npm publish; run ukit mission plan receipt pub-1 success|absent — never replay blindly');
  });

  // V5-10 #269
  // V5-10 #273
  it('a claimed publish stays open in closure with the exact reconcile prerequisite until the registry observation arrives', async () => {
    const c = await setup('s1');
    await publishReq(c);
    await planned(c);
    await intendMutation(A(c, { id: 'pub-7', action: 'npm publish', target: 'registry@1.0.0' }));
    let r = await closureCheck(A(c, { sessionKey: 's1' }));
    expect(r.verdict).toBe('not-closable');
    expect(r.release).toMatchObject({ code: 'release-receipt-missing', unreceipted: 'pub-7' });
    expect(r.items).toContain('release-receipt-missing: publish intent pub-7 is unreceipted (outcome unknown); reconcile the registry (npm view), then run ukit mission plan receipt pub-7 success|absent before any retry');
    await confirmMutation(A(c, { id: 'pub-7', outcome: 'success', ref: 'npm view 1.0.0' }));
    r = await closureCheck(A(c, { sessionKey: 's1' }));
    expect(r.release).toMatchObject({ code: 'release-registry-proof-missing' });
  });

  // V5-10 #96
  it('validation happens at the intent boundary: under owner STOP the intent is refused and nothing is written', async () => {
    const c = await setup('s1');
    await planned(c);
    await recordPrompt({ ...A(c), sessionKey: 's1', text: 'STOP everything now', ownerStop: true });
    expect(readPlan(c.projectRoot, c.missionId).ownerStop).toBeTruthy();
    expect(await intendMutation(A(c, { id: 'pub-1', action: 'npm publish' }))).toEqual({ ok: false, reason: 'owner-stop' });
    expect(events(c, 'mutation.intent')).toHaveLength(0);
  });
});

describe('update and resume path', () => {
  // V5-10 #275
  it('after the fold cache is dropped the intent provenance is rebuilt, and an intent written before attempts existed still takes one receipt', async () => {
    const c = await setup('s1');
    await planned(c);
    // predecessor shape: no attempt / candidate / producer fields
    await appendEvent(c.projectRoot, c.missionId, { kind: 'mutation.intent', dedupeKey: 'legacy-1', data: { id: 'old-1', action: 'git push', target: 'origin', head: '' } });
    await intendMutation(A(c, { id: 'new-1', action: 'npm publish', sessionKey: 's1' }));
    readPlan(c.projectRoot, c.missionId);
    fs.rmSync(_planFoldFile(c.projectRoot, c.missionId));
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.mutations.find((m) => m.id === 'new-1')).toMatchObject({ status: 'unknown', attempt: 1, candidate: 'cand-1', by: { session: 's1' } });
    expect(st.mutations.find((m) => m.id === 'old-1').attempt).toBeUndefined();
    expect(nextStep(st).kind).toBe('reconcile-mutation');
    expect((await confirmMutation(A(c, { id: 'old-1', outcome: 'success', ref: 'git ls-remote' }))).ok).toBe(true);
    expect(await confirmMutation(A(c, { id: 'old-1', outcome: 'absent' }))).toEqual({ ok: false, reason: 'already-success' });
    expect(mut(c, 'old-1')).toMatchObject({ status: 'success', ref: 'git ls-remote' });
  });

  // V5-10 #80
  it('the installed ukit mission plan entry writes the same intent schema the library reads, including candidate and attempt', async () => {
    const c = await setup('s1');
    await planned(c);
    expect(await cli(c, ['plan', 'intent', 'pub-9', 'npm publish', 'registry@1.0.0'])).toContain('intent pub-9 recorded');
    const json = JSON.parse(await cli(c, ['plan', 'json']));
    expect(json.mutations.find((m) => m.id === 'pub-9')).toMatchObject({ action: 'npm publish', target: 'registry@1.0.0', status: 'unknown', attempt: 1, candidate: 'cand-1', by: { session: 's1' } });
  });
});
