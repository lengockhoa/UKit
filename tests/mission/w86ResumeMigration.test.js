// @test-size medium
// Wave 8 (N=6) V5-09: explicit resume and migrations - durable STOP state survives older fold snapshots, compaction and a
// session transfer; only an explicit owner work order resumes, through the hook path and the Codex CLI path alike.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { goalStatus, resumeGoal } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { setPlan, setCandidate, addEvidence, readPlan, nextStep, publishDecision, missionOwnerStopFor } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { readActive, readEvents, missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const A = (c, x = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...x });
const plan = (c) => readPlan(c.projectRoot, c.missionId);
const hook = (c, payload, sid = c.sessionKey) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: sid, ...payload } });
const say = (c, prompt, sid) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt }, sid);
const agent = (c, id) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general', run_in_background: true } });
const status = (c, sk = c.sessionKey) => goalStatus(c.projectRoot, c.missionId, sk);
const cli = async (c, sk, ...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: sk }); return { out: lines.join('\n'), code: process.exitCode }; };
const kinds = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);
const dir = (c) => missionDir(c.projectRoot, c.missionId);
const denied = (o) => /"permissionDecision":"deny"/.test(o?.stdout || '');

async function stopped() {
  const c = await setup('s1');
  await say(c, 'Add a CSV export to the reports page.');
  c.missionId = readActive(c.projectRoot).sessions.s1.missionId;
  await setPlan({ ...A(c), objective: 'csv export', milestones: [{ id: 'M1', title: 'impl' }] });
  await setCandidate({ ...A(c), id: 'c1', version: '1.0.0' });
  await agent(c, 'w1');
  await say(c, 'stop');
  return c;
}
// An older installed version left fold caches in a format this version does not trust.
function ageSnapshots(c) {
  const pf = path.join(dir(c), 'plan-fold.json');
  const gf = path.join(dir(c), 'goal-fold.json');
  const p = JSON.parse(fs.readFileSync(pf, 'utf8')); p.v = 1; p.state = null; fs.writeFileSync(pf, JSON.stringify(p));
  const g = JSON.parse(fs.readFileSync(gf, 'utf8')); g.v = 1; g.sessions = {}; fs.writeFileSync(gf, JSON.stringify(g));
}

describe('durable STOP across update, compaction and session transfer', () => {
  // V5-09 #102
  // V5-09 #425
  // V5-09 #444
  // V5-09 #117
  it('older fold snapshots left by a previous version are rebuilt from the journal and the STOP still holds', async () => {
    const c = await stopped();
    plan(c); // the product writes its own format first
    const version = () => JSON.parse(fs.readFileSync(path.join(dir(c), 'plan-fold.json'), 'utf8')).v;
    const current = version();
    expect(current).toBeGreaterThan(1);
    ageSnapshots(c);
    expect(version()).toBe(1);
    expect(status(c).stopped).toMatchObject({ checkpoint: 1 });
    expect(status(c).dispatches.find((d) => d.toolUseId === 'w1')).toMatchObject({ status: 'running', stopRequested: true });
    expect(plan(c)).toMatchObject({ objective: 'csv export', ownerStop: { promptId: 'P-2' } });
    expect(nextStep(plan(c)).kind).toBe('stopped');
    expect(denied(await agent(c, 'w2'))).toBe(true);
    expect(version()).toBe(current);
  });

  // V5-09 #102
  // V5-09 #108
  // V5-09 #115
  // V5-09 #316
  it('a new session after compaction sees the STOP and the stopped next step in its restore text and plan view', async () => {
    const c = await stopped();
    const r = await renderRestore({ ...A(c), sessionKey: 's2' });
    expect(r.text).toContain('OWNER STOP / BLOCKERS (context refresh does not re-authorize):');
    expect(r.text).toContain('- owner STOP in P-2: wait for a new owner prompt');
    expect(r.text).toContain('- next (stopped): owner STOP in P-2; wait for a new owner prompt');
    const p = await cli(c, 's2', 'plan');
    expect(p.out).toContain('next (stopped)');
  });

  // V5-09 #114
  it('the canonical STOP record is one goal.stop event carrying the checkpoint and the running ids; a repeated STOP adds none', async () => {
    const c = await stopped();
    await say(c, 'dừng lại');
    const ev = kinds(c, 'goal.stop');
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ sessionKey: 's1', data: { checkpoint: 1, running: ['w1'], goalId: status(c).goalId } });
  });
});

describe('explicit resume only', () => {
  // V5-09 #111
  // V5-09 #119
  // V5-09 #307
  it('an acknowledgement or a question keeps the STOP; an explicit work order resumes and settles the stop-requested worker', async () => {
    const c = await stopped();
    for (const t of ['ok', 'ừ được', 'Trạng thái thế nào?']) {
      await say(c, t);
      expect(plan(c).ownerStop, t).toEqual({ promptId: 'P-2' });
      expect(status(c).stopped, t).toBeTruthy();
    }
    await say(c, 'Tiếp tục làm CSV export.');
    expect(plan(c).ownerStop).toBeNull();
    expect(status(c).stopped).toBeNull();
    expect(status(c).dispatches.find((d) => d.toolUseId === 'w1').status).toBe('killed');
    expect(plan(c).jobs.find((j) => j.jobId === 'dispatch-w1').status).toBe('cancelled');
    expect(nextStep(plan(c))).toEqual({ kind: 'milestone', milestone: 'M1', action: 'Start M1: impl' });
  });

  // V5-09 #317
  // V5-09 #110
  // V5-09 #313
  it('the Codex CLI path keeps the same STOP semantics: dispatch and guard refuse until an explicit work order is captured', async () => {
    const c = await setup('s1');
    await cli(c, 's1', 'capture', 'Add a CSV export to the reports page.');
    c.missionId = readActive(c.projectRoot).sessions.s1.missionId;
    await cli(c, 's1', 'dispatch', 'start', 'w1', 'build csv', '--background');
    const st = await cli(c, 's1', 'capture', 'stop');
    expect(st.out).toContain('Still running and owned by this task, stop them now');
    expect(st.out).toContain('w1 (build csv)');
    let r = await cli(c, 's1', 'dispatch', 'start', 'w2', 'more');
    expect(r.code).toBe(1);
    expect(r.out).toContain('dispatch w2 REFUSED - Owner STOP is in effect');
    await cli(c, 's1', 'capture', 'ok');
    expect((await cli(c, 's1', 'guard', 'git', 'commit', '-m', 'x')).code).toBe(1);
    await cli(c, 's1', 'capture', 'Tiếp tục làm CSV export.');
    r = await cli(c, 's1', 'guard', 'git', 'commit', '-m', 'x');
    expect(r.code).toBe(0);
    expect(r.out).toContain('allowed (git command; no STOP, gates met)');
  });

  // V5-09 #311
  // V5-09 #315
  it('a resume refused by another controller reports the reason and leaves the goal stopped with no resume event', async () => {
    const c = await stopped();
    expect((await acquireController({ ...A(c), sessionKey: 's9' })).ok).toBe(true);
    expect(await resumeGoal({ ...A(c), sessionKey: 's1' })).toEqual({ ok: false, resumed: false, reason: 'controller-held' });
    expect(status(c).stopped).toBeTruthy();
    expect(kinds(c, 'goal.resume')).toHaveLength(0);
  });

  // V5-09 #116
  // V5-09 #309
  it('a resume on a goal that is not stopped is a no-op, and a second resume after one landed adds nothing', async () => {
    const c = await stopped();
    await say(c, 'Tiếp tục làm CSV export.');
    expect(kinds(c, 'goal.resume')).toHaveLength(1);
    expect(await resumeGoal({ ...A(c), sessionKey: 's1' })).toEqual({ ok: true, resumed: false });
    expect(kinds(c, 'goal.resume')).toHaveLength(1);
  });

  // V5-09 #320
  // V5-09 #312
  it('verified gates recorded before the STOP stay usable after resume, and a corrective candidate change reopens them', async () => {
    const c = await stopped();
    await addEvidence({ ...A(c), kind: 'release-verify', ref: 'yarn release:verify PASS' });
    await addEvidence({ ...A(c), kind: 'review', ref: 'APPROVED' });
    expect(publishDecision(plan(c), { version: '1.0.0' }).decision).toBe('stopped');
    await say(c, 'Tiếp tục, phát hành bản 1.0.0.');
    expect(publishDecision(plan(c), { version: '1.0.0' })).toEqual({ decision: 'eligible', missing: [] });
    await setCandidate({ ...A(c), id: 'c2', version: '1.0.0' });
    expect(publishDecision(plan(c), { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-verify', 'review'] });
  });

  // V5-09 #303
  it('an independent session in the same repo is not bound by this session STOP gate', async () => {
    const c = await stopped();
    expect(missionOwnerStopFor(c.projectRoot, ['s1'])).toBe(true);
    expect(missionOwnerStopFor(c.projectRoot, ['other'])).toBe(false);
    expect(status(c, 'other')).toBeNull();
  });
});
