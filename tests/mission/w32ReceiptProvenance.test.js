// V5-08 wave-3: receipt origin binding, foreign/stale receipts, drift and closure over the current requirement set.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, setPlanBlocker, readPlan, publishDecision, explainMissing, guardCommand, renderPlan, nextStep,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../src/cli/commands/mission.js';
import { readActive } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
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

describe('receipt origin binding', () => {
  // V5-08 #102
  it('a receipt is bound to task, job, worktree, candidate and the issued requirement revision', async () => {
    const c = await setup(); write(c, 'src/f0.js', 'a');
    const [a] = await reqs(c, TWO.slice(0, 1));
    const cand = { head: 'h1', dirtySha: 'd1' };
    expect((await record(c, a.ac, { kind: 'test', ref: 'vitest#1', missionId: c.missionId, taskId: a.task, jobId: 'bash-bq7', worktree: '/wt/feature', taskRevision: 1, candidate: cand, files: ['src/f0.js'] })).ok).toBe(true);
    const ev = (await loadGraph(c)).state.acs[a.ac].evidence[0];
    expect(ev).toMatchObject({ missionId: c.missionId, taskId: a.task, jobId: 'bash-bq7', worktree: '/wt/feature', taskRevision: 1, candidate: cand, files: ['src/f0.js'] });
  });

  // V5-08 #102
  it('the Codex CLI verify path records job and worktree origin on the receipt', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w32-verify-'));
    const lines = []; process.exitCode = 0;
    try {
      const run = (...argv) => runMission({ projectRoot: root, argv, log: (l) => lines.push(l) });
      await run('capture', 'Add a CSV export to the reports page.');
      await run('verify', 'all', 'test', 'true # vitest-run-9', '--run', '--job', 'bash-bq9', '--worktree=/wt/csv');
      expect(lines.join('\n')).toMatch(/verified AC-\d+ by test true # vitest-run-9/);
      const active = readActive(root);
      const missionId = active.activeMissionId || Object.values(active.sessions || {})[0]?.missionId;
      const g = await loadGraph({ projectRoot: root, missionId });
      const ev = Object.values(g.state.acs).flatMap((x) => x.evidence || []);
      expect(ev.length).toBeGreaterThan(0);
      for (const e of ev) expect(e).toMatchObject({ jobId: 'bash-bq9', worktree: '/wt/csv', ref: 'true # vitest-run-9' });
    } finally { fs.rmSync(root, { recursive: true, force: true }); process.exitCode = 0; }
  });

  // V5-08 #302 #107
  it('a success receipt from a different task with a similar command is refused, not defaulted to the active task', async () => {
    const c = await setup();
    const [a, b] = await reqs(c, TWO);
    const r = await record(c, a.ac, { kind: 'test', ref: 'yarn test src/f.js', missionId: c.missionId, taskId: b.task });
    expect(r).toEqual({ ok: false, rej: 'foreign-task' });
    const g = await loadGraph(c);
    expect(g.state.acs[a.ac].status).not.toBe('verified');
    expect(g.state.acs[a.ac].evidence || []).toHaveLength(0);
    // The same receipt resolved to its true task through its own provenance verifies that task only.
    expect((await record(c, b.ac, { kind: 'test', ref: 'yarn test src/f.js', missionId: c.missionId, taskId: b.task })).ok).toBe(true);
    const after = await loadGraph(c);
    expect(after.state.acs[b.ac].status).toBe('verified');
    expect(after.state.acs[a.ac].status).not.toBe('verified');
  });

  // V5-08 #307
  it('records both the rejected association and the true original provenance', async () => {
    const c = await setup();
    const [a, b] = await reqs(c, TWO);
    await record(c, a.ac, { kind: 'receipt', ref: 'theirs-1', missionId: 'M-other', taskId: 'T-9', jobId: 'job-x', worktree: '/wt/other' });
    await record(c, a.ac, { kind: 'test', ref: 'similar', missionId: c.missionId, taskId: b.task, jobId: 'bash-b' });
    const rej = (await loadGraph(c)).state.acs[a.ac].rejected; // survives persist + reload
    expect(rej).toHaveLength(2);
    expect(rej[0]).toMatchObject({ reason: 'foreign-mission', ref: 'theirs-1', association: { missionId: c.missionId, taskId: a.task }, origin: { missionId: 'M-other', taskId: 'T-9', jobId: 'job-x', worktree: '/wt/other' } });
    expect(rej[1]).toMatchObject({ reason: 'foreign-task', association: { taskId: a.task }, origin: { taskId: b.task, jobId: 'bash-b' } });
  });

  // V5-08 #305
  it('only the correct applicable result closes the obligation', async () => {
    const c = await setup();
    const [a] = await reqs(c, TWO.slice(0, 1));
    await record(c, a.ac, { kind: 'test', ref: 'unavailable: gateway timeout' });
    await record(c, a.ac, { kind: 'receipt', ref: 'r', missionId: 'M-other' });
    await record(c, a.ac, { kind: 'audit', ref: 'wrong kind' });
    await record(c, a.ac, { kind: 'test', ref: 'r2', missionId: c.missionId, taskId: 'T-999' });
    expect((await check(c)).verdict).toBe('not-closable');
    expect((await record(c, a.ac, { kind: 'test', ref: 'vitest ok', missionId: c.missionId, taskId: a.task })).ok).toBe(true);
    expect((await check(c)).verdict).toBe('closable');
  });
});

describe('stale history and drift', () => {
  // V5-08 #104 #345
  it('stale evidence stays retrievable as history without current acceptance; independent proof survives', async () => {
    const c = await setup(); write(c, 'src/f0.js', 'a'); write(c, 'src/f1.js', 'b');
    const [a, b] = await reqs(c, TWO);
    await record(c, a.ac, { kind: 'test', ref: 't0', files: ['src/f0.js'] });
    await record(c, b.ac, { kind: 'test', ref: 't1', files: ['src/f1.js'] });
    write(c, 'src/f0.js', 'changed');
    const r = await check(c);
    expect(r.stale).toEqual([{ id: a.rq, files: ['src/f0.js'] }]);
    expect(r.requirements.satisfied).toBe(1);
    const g = await loadGraph(c);
    expect(g.state.acs[a.ac].evidence.map((e) => e.ref)).toEqual(['t0']); // history kept
    expect(g.state.acs[b.ac].evidence.map((e) => e.ref)).toEqual(['t1']);
    expect(r.stale.some((x) => x.id === b.rq)).toBe(false);
  });

  // V5-08 #342 #344
  it('checks done for two independent scopes before interruption; both real changes are detected after restore', async () => {
    const c = await setup(); write(c, 'src/f0.js', 'a'); write(c, 'src/f1.js', 'b');
    const [a, b] = await reqs(c, TWO);
    await record(c, a.ac, { kind: 'test', ref: 't0', files: ['src/f0.js'] });
    await record(c, b.ac, { kind: 'test', ref: 't1', files: ['src/f1.js'] });
    expect((await check(c)).verdict).toBe('closable'); // both scopes verified before the interruption
    write(c, 'src/f0.js', 'edit while away'); write(c, 'src/f1.js', 'another edit');
    const r = await check(c); // a fresh process: graph reloaded from disk
    expect(r.stale.map((x) => [x.id, x.files])).toEqual([[a.rq, ['src/f0.js']], [b.rq, ['src/f1.js']]]);
    expect(r.verdict).toBe('not-closable');
  });

  // V5-08 #346 #146
  it('affected checks rerun on the current candidate restore closure; unaffected verified proof is reused', async () => {
    const c = await setup(); write(c, 'src/f0.js', 'a'); write(c, 'src/f1.js', 'b');
    const [a, b] = await reqs(c, TWO);
    await record(c, a.ac, { kind: 'test', ref: 't0', files: ['src/f0.js'] });
    await record(c, b.ac, { kind: 'test', ref: 't1', files: ['src/f1.js'] });
    write(c, 'src/f0.js', 'drift');
    expect((await check(c)).verdict).toBe('not-closable');
    await record(c, a.ac, { kind: 'test', ref: 't0-rerun', files: ['src/f0.js'] }); // hashes the current content
    const r = await check(c);
    expect(r.verdict).toBe('closable');
    expect((await loadGraph(c)).state.acs[b.ac].evidence.map((e) => e.ref)).toEqual(['t1']); // not rerun, still counts
  });

  // V5-08 #347
  it('final closure evaluates the new effective requirement set after a requirement is added', async () => {
    const c = await setup();
    const [a] = await reqs(c, TWO.slice(0, 1));
    await record(c, a.ac, { kind: 'test', ref: 't0' });
    expect((await check(c)).verdict).toBe('closable');
    const [n] = await reqs(c, ['Add pagination to the report table.']);
    const r = await check(c);
    expect(r).toMatchObject({ verdict: 'not-closable', requirements: { total: 2, satisfied: 1 } });
    expect(r.unverified.map((x) => x.id)).toEqual([n.rq]);
  });

  // V5-08 #425
  it('stale candidate evidence cannot support a new release', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'A', title: 'a' }] });
    await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
    await addEvidence({ ...lib(c), kind: 'release-verify', ref: 'rv1' });
    await addEvidence({ ...lib(c), kind: 'review', ref: 'APPROVED' });
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '1.0.0' }).decision).toBe('eligible');
    await setCandidate({ ...lib(c), id: 'cand-2', version: '1.0.1' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(publishDecision(st, { version: '1.0.1' })).toEqual({ decision: 'not-eligible', missing: ['release-verify', 'review'] });
    expect(explainMissing(st, { version: '1.0.1' })[0]).toMatch(/release-verify: bound to superseded candidate cand-1, current is cand-2/);
    expect(guardCommand('npm publish', { st })).toMatchObject({ allowed: false, reason: 'release-gate' });
  });
});

describe('closure and state distinctness', () => {
  // V5-08 #427
  it('closes only after the current applicable final obligations are verified', async () => {
    const c = await setup();
    const [a] = await reqs(c, ['Fix the export and publish it to npm.']);
    await record(c, a.ac, { kind: 'test', ref: 't0' });
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.release).toMatchObject({ code: 'release-receipt-missing', requirement: a.rq });
    const { recordRelease } = await import('../../template_project/.claude/ukit/runtime/mission/plan.mjs');
    await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'A', title: 'a' }] });
    await recordRelease({ ...lib(c), version: '1.0.0', verifiedRef: 'verify-release --post-publish PASS' });
    expect((await check(c)).verdict).toBe('closable');
  });

  // V5-08 #453
  it('active, failed, waiting, blocked and verified outcomes stay distinct in the task state', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'A', title: 'a' }, { id: 'B', title: 'b' }] });
    await setCandidate({ ...lib(c), id: 'cand-1' });
    await startJob({ ...lib(c), jobId: 'active-1', kind: 'build', blocks: 'A' });
    await startJob({ ...lib(c), jobId: 'fail-1', kind: 'lint' });
    await endJob({ ...lib(c), jobId: 'fail-1', outcome: 'failure', ref: 'exit 1' });
    await addEvidence({ ...lib(c), kind: 'test', ref: 'ok-run' });
    await setPlanBlocker({ ...lib(c), id: 'BLK', cause: 'missing credential', prerequisite: 'owner token', milestone: 'B' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.jobs.map((j) => [j.jobId, j.status])).toEqual([['active-1', 'running'], ['fail-1', 'failure']]);
    expect(st.blockers).toMatchObject([{ id: 'BLK', milestone: 'B' }]);
    expect(st.evidence.find((e) => e.ref === 'ok-run')).toMatchObject({ ok: true, stale: false });
    const n = nextStep(st);
    expect(n.kind).toBe('await-job'); // waiting on the active job
    const text = renderPlan(st, 2000);
    expect(text).toMatch(/job active-1 build running/);
    expect(text).toMatch(/job fail-1 lint failure/);
    expect(text).toMatch(/next \(await-job\)/);
  });
});
