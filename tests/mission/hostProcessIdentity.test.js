// V5-08: Codex jobs carry a verifiable host identity (OS pid + start time); liveness never mistakes a reused pid for the job.
import { afterEach, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { processIdentity, processLiveness } from '../../template_project/.claude/ukit/runtime/mission/hostproc.mjs';
import { goalStatus, jobStart, jobLiveness, reconcileJobs } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { session_id: c.sessionKey, ...payload } });
const withGoal = async () => {
  const c = await setup();
  await hook(c, { hook_event_name: 'UserPromptSubmit', prompt: 'Run the full test suite and fix failures.' });
  await hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'toolu_a', tool_input: { description: 'x', subagent_type: 'g' } });
  return c;
};
const fake = (table) => (pid) => table[pid] || { exists: false, start: null };

describe('host process identity', () => {
  it('records a verified identity for a real live process and reports it alive', async () => {
    const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{},20000)'], { stdio: 'ignore' });
    try {
      const id = processIdentity(child.pid);
      if (process.platform === 'win32') { expect(id.status).toBe('unknown'); return; }
      expect(id).toMatchObject({ pid: child.pid, status: 'verified' });
      expect(id.start).toMatch(/\d{4}/);
      expect(processLiveness(id)).toBe('alive');
    } finally { child.kill(); }
  });
  it('a pid whose start time changed is reused, not the job; a missing pid is dead', () => {
    const rec = { pid: 4242, start: 'Mon Dec  9 10:00:00 2026', status: 'verified' };
    expect(processLiveness(rec, { probe: fake({ 4242: { exists: true, start: 'Mon Dec  9 10:00:00 2026' } }) })).toBe('alive');
    expect(processLiveness(rec, { probe: fake({ 4242: { exists: true, start: 'Tue Dec 10 09:00:00 2026' } }) })).toBe('reused');
    expect(processLiveness(rec, { probe: fake({}) })).toBe('dead');
  });
  it('unverifiable identity is UNKNOWN, never alive or dead', () => {
    expect(processIdentity(77, { probe: () => ({ exists: null, start: null }) })).toEqual({ pid: 77, start: null, status: 'unknown' });
    expect(processLiveness({ pid: 77, start: null, status: 'unknown' })).toBe('unknown');
    expect(processLiveness(null)).toBe('unknown');
    expect(processLiveness({ pid: 5, start: 's', status: 'verified' }, { probe: () => ({ exists: null, start: null }) })).toBe('unknown');
  });
});

describe('job start/status/reconcile with pid', () => {
  it('stores proc on the goal.job event and reconcile settles only dead/reused jobs', async () => {
    const c = await withGoal();
    const probe = fake({ 11: { exists: true, start: 'S1' }, 12: { exists: true, start: 'S2' }, 13: { exists: true, start: 'S3' } });
    for (const [id, pid] of [['alive', 11], ['reused', 12], ['dead', 13]]) await jobStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, engine: 'codex', taskId: id, command: 'sleep', pid, probe });
    await jobStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, engine: 'codex', taskId: 'nopid', command: 'sleep' });
    expect(readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'goal.job').data.proc).toEqual({ pid: 11, start: 'S1', status: 'verified' });
    const later = fake({ 11: { exists: true, start: 'S1' }, 12: { exists: true, start: 'OTHER' } }); // 13 gone
    const live = jobLiveness({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, probe: later });
    expect(Object.fromEntries(live.map((j) => [j.taskId, j.liveness]))).toEqual({ alive: 'alive', reused: 'reused', dead: 'dead', nopid: 'unknown' });
    const rec = await reconcileJobs({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, probe: later });
    expect(rec.filter((j) => j.settled).map((j) => j.taskId).sort()).toEqual(['dead', 'reused']);
    const st = Object.fromEntries(goalStatus(c.projectRoot, c.missionId, c.sessionKey).jobs.map((j) => [j.taskId, j.status]));
    expect(st).toEqual({ alive: 'running', reused: 'failed', dead: 'failed', nopid: 'running' });
  });
});
