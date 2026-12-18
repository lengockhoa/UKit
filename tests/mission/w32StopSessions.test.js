// V5-08 wave-3: owner STOP across session changes - cache/session loss, pending work, replays, resume path, foreign work.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, mkRoot } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { runHook as gate } from '../../template_project/.claude/hooks/owner-stop-gate.mjs';
import { readActive, readEvents, missionDir, writeJsonAtomicFile } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import {
  setPlan, setCandidate, setNext, startJob, endJob, intendMutation, addEvidence, readPlan, nextStep, guardCommand, publishDecision,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { dispatchStart, dispatchEnd, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(cleanRoots);
const say = (c, sid, prompt) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: sid, hook_event_name: 'UserPromptSubmit', prompt } });
const denied = async (c, sid) => (await gate({ projectRoot: c.projectRoot, env: {}, payload: { hook_event_name: 'PreToolUse', session_id: sid, tool_name: 'Agent' } })).stdout.includes('deny');
const midOf = (c, sid) => readActive(c.projectRoot).sessions[sid].missionId;
const fork = (c) => { const a = readActive(c.projectRoot); a.activeMissionId = null; writeJsonAtomicFile(path.join(c.projectRoot, '.ukit', 'storage', 'mission', 'active.json'), a); };
const count = (c, mid, kind) => readEvents(c.projectRoot, mid).filter((e) => e.kind === kind).length;
// Host session loss / compaction / upgrade: every derived cache is gone; only the durable event log and journal remain.
const dropCaches = (c, mid) => { for (const f of ['plan-fold.json', 'goal-fold.json']) fs.rmSync(path.join(missionDir(c.projectRoot, mid), f), { force: true }); };
const WORK = 'implement the export feature in src/export.js';

async function planned(sid = 'A') {
  const c = await setup(sid);
  await say(c, sid, WORK);
  const mid = midOf(c, sid);
  const L = { projectRoot: c.projectRoot, missionId: mid };
  await setPlan({ ...L, objective: 'export', milestones: [{ id: 'M1', title: 'impl' }, { id: 'M2', title: 'docs' }] });
  await setCandidate({ ...L, id: 'cand-1', version: '1.0.0' });
  return { c, mid, L };
}

describe('STOP record durability', () => {
  // V5-08 #164
  it('the STOP survives loss of every derived cache plus a new host session', async () => {
    const { c, mid, L } = await planned();
    await say(c, 'A', 'stop');
    dropCaches(c, mid);
    await say(c, 'AFTER-UPGRADE', 'what is the status?');
    expect(midOf(c, 'AFTER-UPGRADE')).toBe(mid);
    expect(nextStep(readPlan(c.projectRoot, mid)).kind).toBe('stopped');
    expect(await denied(c, 'AFTER-UPGRADE')).toBe(true);
    expect(await startJob({ ...L, jobId: 'j-new', kind: 'tests' })).toMatchObject({ ok: false, reason: 'owner-stop' });
    expect(guardCommand('git push origin main', { st: readPlan(c.projectRoot, mid) })).toMatchObject({ allowed: false, reason: 'owner-stop' });
  });

  // V5-08 #361
  it('reconnect restores the stopped task without any new owned launch', async () => {
    const { c, mid } = await planned();
    await say(c, 'A', 'stop');
    dropCaches(c, mid);
    await say(c, 'RECONNECT', 'ok');
    const before = { job: count(c, mid, 'job.start'), plan: readPlan(c.projectRoot, mid).jobs.length };
    const r = await dispatchStart({ projectRoot: c.projectRoot, missionId: mid, sessionKey: 'RECONNECT', toolUseId: 'rc-1', description: 'resume worker', background: true });
    expect(r).toMatchObject({ ok: true, ownerStop: true, jobStarted: false, jobReason: 'owner-stop' });
    expect(goalStatus(c.projectRoot, mid, 'RECONNECT').dispatches.find((d) => d.toolUseId === 'rc-1').status).not.toBe('running');
    expect({ job: count(c, mid, 'job.start'), plan: readPlan(c.projectRoot, mid).jobs.length }).toEqual(before);
  });
});

describe('STOP with pending work', () => {
  // V5-08 #362
  it('stopping a root with one pending background job and a queued branch starts nothing and cancels the pending job', async () => {
    const { c, mid, L } = await planned();
    await setNext({ ...L, action: 'write the M2 docs branch' }); // the queued branch
    expect((await dispatchStart({ ...L, sessionKey: 'A', toolUseId: 'bg-1', description: 'impl worker', background: true })).jobStarted).not.toBe(false);
    expect(readPlan(c.projectRoot, mid).jobs.map((j) => [j.jobId, j.status])).toEqual([['dispatch-bg-1', 'running']]);
    await say(c, 'A', 'stop');
    expect(goalStatus(c.projectRoot, mid, 'A').dispatches.find((d) => d.toolUseId === 'bg-1').stopRequested).toBe(true);
    expect(nextStep(readPlan(c.projectRoot, mid)).kind).toBe('stopped'); // the queued branch is not offered
    expect(await dispatchStart({ ...L, sessionKey: 'A', toolUseId: 'branch-1', description: 'write the M2 docs branch', background: true })).toMatchObject({ ownerStop: true, jobStarted: false });
    // The pending job reports success late: it is recorded as cancelled, never as a completed branch.
    await dispatchEnd({ ...L, sessionKey: 'A', toolUseId: 'bg-1', status: 'completed', force: true });
    expect(readPlan(c.projectRoot, mid).jobs.map((j) => [j.jobId, j.status])).toEqual([['dispatch-bg-1', 'cancelled']]);
  });

  // V5-08 #363
  it('a valid terminal event recorded before STOP and replayed after reconnect changes nothing', async () => {
    const { c, mid, L } = await planned();
    await dispatchStart({ ...L, sessionKey: 'A', toolUseId: 'bg-ok', description: 'impl worker', background: true });
    await dispatchEnd({ ...L, sessionKey: 'A', toolUseId: 'bg-ok', status: 'completed', force: true });
    await say(c, 'A', 'stop');
    dropCaches(c, mid);
    const n = readEvents(c.projectRoot, mid).length;
    expect(await dispatchEnd({ ...L, sessionKey: 'A', toolUseId: 'bg-ok', status: 'completed', force: true })).toMatchObject({ duplicate: true });
    expect(await endJob({ ...L, jobId: 'dispatch-bg-ok', outcome: 'success', ref: 'bg-ok' })).toEqual({ ok: true, duplicate: true });
    expect(readEvents(c.projectRoot, mid).length).toBe(n);
    expect(readPlan(c.projectRoot, mid).jobs.find((j) => j.jobId === 'dispatch-bg-ok').status).toBe('success'); // not rewritten to cancelled
  });
});

describe('explicit resume', () => {
  // V5-08 #406
  it('after a cache-less restart, acknowledgements, questions and prohibitions keep the STOP; only a work order lifts it', async () => {
    const { c, mid } = await planned();
    await say(c, 'A', 'stop');
    dropCaches(c, mid);
    for (const p of ['ok', 'đang làm gì vậy?', "don't publish anything"]) {
      await say(c, 'NEW', p);
      expect(nextStep(readPlan(c.projectRoot, mid)).kind).toBe('stopped');
    }
    await say(c, 'NEW', 'tiếp tục làm export');
    expect(nextStep(readPlan(c.projectRoot, mid)).kind).toBe('milestone');
    expect(await denied(c, 'NEW')).toBe(false);
  });

  // V5-08 #366
  it('the Codex CLI capture path is the control path: it stops, the guard refuses, and an explicit order resumes', async () => {
    const root = mkRoot();
    const lines = []; process.exitCode = 0;
    const run = (...argv) => runMission({ projectRoot: root, argv, log: (l) => lines.push(l) });
    try {
      await run('capture', WORK);
      await run('capture', 'stop');
      lines.length = 0;
      await run('guard', 'git', 'commit', '-m', 'x');
      expect(lines.join('\n')).toMatch(/REFUSED - owner STOP/);
      expect(process.exitCode).toBe(1);
      process.exitCode = 0; lines.length = 0;
      await run('capture', 'ok');
      await run('guard', 'git', 'commit', '-m', 'x');
      expect(lines.join('\n')).toMatch(/REFUSED - owner STOP/);
      process.exitCode = 0; lines.length = 0;
      await run('capture', 'continue the export work');
      await run('guard', 'git', 'commit', '-m', 'x');
      expect(lines.join('\n')).toMatch(/mission guard: allowed/);
      expect(process.exitCode).toBe(0);
    } finally { process.exitCode = 0; }
  });

  // V5-08 #166
  it('resume settles stop-requested work and re-checks gates on the current candidate before any side effect', async () => {
    const { c, mid, L } = await planned();
    await dispatchStart({ ...L, sessionKey: 'A', toolUseId: 'bg-2', description: 'impl worker', background: true });
    await addEvidence({ ...L, kind: 'release-verify', ref: 'rv-old' });
    await addEvidence({ ...L, kind: 'review', ref: 'APPROVED' });
    await say(c, 'A', 'stop');
    await setCandidate({ ...L, id: 'cand-2', version: '1.0.1' }); // the worktree moved while stopped
    await say(c, 'A', 'continue with the export');
    // The stop-requested worker is settled, not silently revived.
    expect(goalStatus(c.projectRoot, mid, 'A').dispatches.find((d) => d.toolUseId === 'bg-2').status).toBe('killed');
    const st = readPlan(c.projectRoot, mid);
    expect(st.ownerStop).toBeNull();
    expect(publishDecision(st, { version: '1.0.1' })).toEqual({ decision: 'not-eligible', missing: ['release-verify', 'review'] });
    expect(guardCommand('npm publish', { st })).toMatchObject({ allowed: false, reason: 'release-gate' });
  });
});

describe('foreign and preserved behaviour', () => {
  // V5-08 #365 #167
  it('another mission keeps its running job, finishes it and launches new authorized work while this one is stopped', async () => {
    const { c, mid } = await planned();
    fork(c);
    await say(c, 'OTHER', 'Add a CSV export to the reports page.');
    const om = midOf(c, 'OTHER');
    expect(om).not.toBe(mid);
    const O = { projectRoot: c.projectRoot, missionId: om };
    await setPlan({ ...O, objective: 'csv', milestones: [{ id: 'C1', title: 'csv' }] });
    await dispatchStart({ ...O, sessionKey: 'OTHER', toolUseId: 'o-bg', description: 'csv worker', background: true });
    await say(c, 'A', 'stop');
    expect(goalStatus(c.projectRoot, om, 'OTHER').dispatches.find((d) => d.toolUseId === 'o-bg').stopRequested).toBeFalsy();
    await dispatchEnd({ ...O, sessionKey: 'OTHER', toolUseId: 'o-bg', status: 'completed', force: true });
    expect(readPlan(c.projectRoot, om).jobs.find((j) => j.jobId === 'dispatch-o-bg').status).toBe('success');
    expect(await dispatchStart({ ...O, sessionKey: 'OTHER', toolUseId: 'o-2', description: 'csv tests', background: true })).toMatchObject({ ok: true, jobStarted: true });
    expect((await intendMutation({ ...O, id: 'c1', action: 'git commit' })).ok).toBe(true);
    expect(nextStep(readPlan(c.projectRoot, mid)).kind).toBe('stopped');
  });

  // V5-08 #369
  it('ordinary guards still hold after a STOP and resume: duplicate job ids, running identities and release gates', async () => {
    const { c, mid, L } = await planned();
    await say(c, 'A', 'stop');
    await say(c, 'A', 'resume the export work');
    expect((await startJob({ ...L, jobId: 'v1', kind: 'verify', key: 'suite' })).ok).toBe(true);
    expect(await startJob({ ...L, jobId: 'v1', kind: 'verify', key: 'lint' })).toMatchObject({ ok: false, reason: 'duplicate-job-id' });
    expect(await startJob({ ...L, jobId: 'v2', kind: 'verify', key: 'suite' })).toMatchObject({ ok: false, reason: 'already-running' });
    expect(guardCommand('npm publish', { st: readPlan(c.projectRoot, mid) })).toMatchObject({ allowed: false, reason: 'release-gate' });
    expect(guardCommand('ls -la', { st: readPlan(c.projectRoot, mid) })).toEqual({ allowed: true, kind: null });
  });
});
