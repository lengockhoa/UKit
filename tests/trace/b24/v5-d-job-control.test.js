// @test-size medium
// b24 lane D: [063] host liveness decides running vs terminal; [065] a job result is validated on job, command, owner, candidate and
// executed scope; [122] owner, task, project and worktree are validated before acquiring active control. 4 cases.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { makeGitRepo } from '../../fixtures/gitRepo.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { setPlan, setCandidate, readPlan, nextStep } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { acquireController, controllerStatus } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { recordSessionBase, claimWorktree } from '../../../template_project/.claude/ukit/runtime/mission/worktree-binding.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

const repos = []; const dirs = [];
afterEach(() => { cleanRoots(); for (const r of repos.splice(0)) r.cleanup(); for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); process.exitCode = 0; });
const cli = async (c, key, ...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: key }); return { out: lines.join('\n'), code: process.exitCode }; };
const hook = (c, sid, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, payload: { session_id: sid, ...payload } });
const job = (c, id) => readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === id);
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
async function withGoal() {
  const c = await setup('s1');
  await setPlan({ ...lib(c), objective: 'green suite', milestones: [{ id: 'M1', title: 'fix failures' }] });
  await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
  await hook(c, 's1', { hook_event_name: 'UserPromptSubmit', prompt: 'Run the full test suite and fix failures.' });
  await hook(c, 's1', { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'toolu_a', tool_input: { description: 'x', subagent_type: 'g' } });
  return c;
}

describe('b24 D: job and control validation', () => {
  it('[b24D-063] the host process table, not the recorded state, decides running vs terminal: alive while it runs, dead and settled failed once gone', async () => {
    if (process.platform === 'win32') return;
    const c = await withGoal();
    const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{},20000)'], { stdio: 'ignore' });
    try {
      await cli(c, 's1', 'job', 'start', 'h1', 'node', 'sleep', '--pid', String(child.pid));
      // resumed under a new session id: the host is asked, and the running process is reported alive
      expect((await cli(c, 's1', 'job', 'status')).out).toContain(`job h1 running pid=${child.pid} liveness=alive`);
      expect((await cli(c, 's1', 'job', 'reconcile')).out).not.toContain('settled failed');
      expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('await-job');
      child.kill();
      await new Promise((r) => child.on('exit', r));
      // the same recorded "running" job is now terminal according to the host
      expect((await cli(c, 's1', 'job', 'status')).out).toContain('job h1 running');
      expect((await cli(c, 's1', 'job', 'status')).out).toContain('liveness=dead');
      expect((await cli(c, 's1', 'job', 'reconcile')).out).toContain('-> settled failed');
      expect(job(c, 'bash-h1').status).toBe('failure');
      expect(goalStatus(c.projectRoot, c.missionId, 's1').jobs[0].status).toBe('failed');
      expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).not.toBe('await-job');
      // plan reconcile reports a recorded-running job the host does not list, with the recovery action
      await cli(c, 's1', 'plan', 'job', 'start', 'h2', 'test');
      const rec = await cli(c, 's1', 'plan', 'reconcile', '--live-jobs', 'other');
      expect(rec.out).toContain('job h2 (test) recorded running but not live in this host -> ukit mission plan job end h2 failure (suspended)');
    } finally { child.kill(); }
  });

  it('[b24D-065] a result never becomes a job unless started and a success must match its command, owner, candidate and executed scope: each field has a negative case', async () => {
    const c = await withGoal();
    // job launched through the real background-bash hook: command and owner (the goal) are recorded by the product
    await hook(c, 's1', { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'tu-1', tool_input: { command: 'yarn test', run_in_background: true }, tool_response: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bq1' } });
    const goalId = goalStatus(c.projectRoot, c.missionId, 's1').goalId;
    expect(job(c, 'bash-bq1')).toMatchObject({ command: 'yarn test', owner: goalId, candidate: 'cand-1', status: 'running' });
    // job: a result for an id nobody started never becomes a job or a success
    await cli(c, 's1', 'plan', 'job', 'end', 'bash-nope', 'success');
    expect(readPlan(c.projectRoot, c.missionId).jobs.some((j) => j.jobId === 'bash-nope')).toBe(false);
    // command, owner, candidate: one wrong field at a time, each recorded as a failure naming both values
    const wrongCmd = await cli(c, 's1', 'plan', 'job', 'end', 'bash-bq1', 'success', '--command', 'yarn lint');
    expect(wrongCmd.out).toContain('result is for command "yarn lint", not the job command "yarn test"');
    expect(job(c, 'bash-bq1')).toMatchObject({ status: 'failure', commandMismatch: { requested: 'yarn test', executed: 'yarn lint' } });
    await cli(c, 's1', 'plan', 'job', 'start', 'j-own', 'test', '--owner', 'G-real', '--command', 'yarn test');
    const wrongOwner = await cli(c, 's1', 'plan', 'job', 'end', 'j-own', 'success', '--owner', 'G-other');
    expect(wrongOwner.out).toContain('result came from owner "G-other", not the job owner "G-real"');
    expect(job(c, 'j-own')).toMatchObject({ status: 'failure', ownerMismatch: { requested: 'G-real', executed: 'G-other' } });
    await cli(c, 's1', 'plan', 'job', 'start', 'j-cand', 'test');
    const wrongCand = await cli(c, 's1', 'plan', 'job', 'end', 'j-cand', 'success', '--candidate', 'cand-9');
    expect(wrongCand.out).toContain('result ran on candidate "cand-9", not the job candidate "cand-1"');
    expect(job(c, 'j-cand')).toMatchObject({ status: 'failure', candidateMismatch: { requested: 'cand-1', executed: 'cand-9' } });
    await cli(c, 's1', 'plan', 'job', 'start', 'j-scope', 'test', '--scope', 'tests/a');
    const wrongScope = await cli(c, 's1', 'plan', 'job', 'end', 'j-scope', 'success', '--scope', 'tests/b');
    expect(wrongScope.out).toContain('executed scope "tests/b" is not the requested "tests/a"');
    expect(job(c, 'j-scope')).toMatchObject({ status: 'failure', scopeMismatch: { requested: 'tests/a', executed: 'tests/b' } });
    // all five fields agree together: a success
    await cli(c, 's1', 'plan', 'job', 'start', 'j-ok', 'test', '--owner', 'G-real', '--command', 'yarn test', '--scope', 'tests/a');
    const ok = await cli(c, 's1', 'plan', 'job', 'end', 'j-ok', 'success', '--owner', 'G-real', '--command', 'yarn test', '--candidate', 'cand-1', '--scope', 'tests/a');
    expect(ok.out).toContain('job j-ok success');
    expect(job(c, 'j-ok')).toMatchObject({ status: 'success', executedScope: 'tests/a' });
  });

  it('[b24D-122] control is refused before any lease change when the owner, task, project or worktree does not match; a fully matching claim acquires', async () => {
    const repo = makeGitRepo('ukit-b24d-ctl-'); repos.push(repo);
    repo.commitFile('a.js', 'export const a = 1;\n', 'init');
    const root = repo.root;
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 's1' });
    const a = { projectRoot: root, missionId, sessionKey: 's1' };
    const c = { projectRoot: root, missionId };
    const unheld = () => controllerStatus(root, missionId).held;
    recordSessionBase(root, 's1');
    const wt = `${root}-wt`; dirs.push(wt);
    repo.git(['worktree', 'add', '-q', '-b', 'feat-ctl', wt]);
    const bare = `${root}-bare`; dirs.push(bare); repo.git(['worktree', 'add', '-q', '-b', 'feat-bare', bare]); // listed by git but never claimed
    claimWorktree({ projectRoot: root, sessionKey: 's1', worktree: wt });
    const elsewhere = makeGitRepo('ukit-b24d-else-'); repos.push(elsewhere);

    // task
    expect(await acquireController({ ...a, claim: { task: 'M-other' } })).toMatchObject({ ok: false, reason: 'identity-mismatch', field: 'task' });
    // project
    expect(await acquireController({ ...a, claim: { project: elsewhere.root } })).toMatchObject({ ok: false, reason: 'identity-mismatch', field: 'project' });
    // worktree: unclaimed, and claimed by a session other than the asker
    expect(await acquireController({ ...a, claim: { worktree: bare } })).toMatchObject({ ok: false, reason: 'identity-mismatch', field: 'worktree' });
    expect(await acquireController({ ...a, sessionKey: 's2', claim: { worktree: wt } })).toMatchObject({ ok: false, reason: 'identity-mismatch', field: 'worktree' });
    expect(unheld()).toBe(false); // every refusal happened before a lease was written
    // the CLI refuses the same way and names the field
    const refused = await cli(c, 's1', 'controller', 'acquire', '--project', elsewhere.root);
    expect(refused.code).toBe(1);
    expect(refused.out).toContain('refused (identity-mismatch: project');
    expect(unheld()).toBe(false);

    // matching task, project and worktree acquire; owner: another live holder is refused, with and without a claim
    expect(await acquireController({ ...a, claim: { task: missionId, project: root, worktree: wt } })).toMatchObject({ ok: true, generation: 1 });
    expect(await acquireController({ ...a, sessionKey: 's3', claim: { task: missionId, project: root } })).toMatchObject({ ok: false, reason: 'controller-held', holder: { owner: 's1' } });
    expect(controllerStatus(root, missionId)).toMatchObject({ owner: 's1', generation: 1 });
  });
});
