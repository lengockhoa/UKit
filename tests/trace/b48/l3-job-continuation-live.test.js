// @test-size light
// One background job from its start over a killed controller to its exit. LIVE: v5-b48-l3-journey.json (killed and reconnected session) and
// v5-b48-l3-stop.json run2 (failed exit, then a passing one). DRIVE: the shipped hook, gate, CLI and store. Cases: 18
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanRoots, loadGraph, setup } from '../../mission/_wp3-helpers.js';
import { bg, cli, close, events, finish, gate, hook, hostHook, launch, load, reader, refused, registered, say, setConfig, status } from './_l3-drive.js';

const cap = load('journey'); const run = cap.runs.run1; const r = reader(run); const { A } = run.sessions;
const stop = load('stop').runs.run2; const tl = stop.timeline;
const A1 = 'A1 long request, controller killed while job runs'; const A2 = 'A2 reconnect'; const A6 = 'A6 explicit resume with a new requirement';
const note = (c, id, st) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt: `<task-notification>\n<task-id>${id}</task-id>\n<status>${st}</status>\n</task-notification>` });
const jobs = (c) => events(c, 'goal.job', 'job.start', 'goal.job.end', 'job.end');
const start = async () => { const a = await setup('a'); await say(a, 'Fix add() in src/a.js so it returns the sum.'); await launch(a, 'w1', 'Fix add() in src/a.js'); await bg(a, 'j1'); return a; };
const D = {};

beforeAll(async () => {
  const a = await start(); D.a = a; D.goal = status(a).goalId; D.reqs = (await loadGraph(a)).state.reqs;
  D.running = status(a).openJobs; D.cliRunning = await cli(a, 'job', 'status'); D.second = await launch(a, 'w2', 'Read src/b.js and list its exports'); await finish(a, 'w2'); await finish(a, 'w1');
  D.gateRunning = await gate(a); await bg(a, 'j1'); D.repeated = events(a, 'job.start').length; await note(a, 'nobody', 'completed'); D.unknown = events(a, 'goal.job.end', 'job.end').length;
  await cli(a, 'verify', 'AC-1', 'test', 'node -e 0', '--run'); D.closeRunning = await close(a);
  await note(a, 'j1', 'completed'); await note(a, 'j1', 'completed'); await note(a, 'j1', 'failed'); D.again = await cli(a, 'job', 'end', 'j1', 'completed'); D.closeDone = await close(a);
});
afterAll(cleanRoots);

describe('b48 lane 3: actual job continuation, live and driven', () => {
  it('V5-02:143 the resumed session looks at the running process with ps, edits another file while it runs, and reads its end afterwards', () => {
    const s = r.steps(A2, 'main'); const look = s.findIndex((x) => /ps -p/.test(JSON.stringify(x.input ?? ''))); const edit = s.findIndex((x) => x.tool === 'Edit'); const end = s.findIndex((x) => /end 74690 pass/.test(String(x.result ?? '')));
    expect(look).toBeGreaterThanOrEqual(0); expect(edit).toBeGreaterThan(look); expect(end).toBeGreaterThan(edit); expect(JSON.stringify(s[edit].input)).toContain('src/b.js');
    expect(D.cliRunning.out).toMatch(/job j1 running/); expect(refused(D.second)).toBe(false);
  });
  it('V5-02:148 a failed exit is recorded as a failure and opens the way for one corrected run', async () => {
    const a = await start(); await note(a, 'j1', 'failed'); expect(events(a, 'job.end').map((e) => e.data.outcome)).not.toContain('success'); expect(status(a).openJobs).toEqual([]);
    await bg(a, 'j2'); expect(status(a).openJobs.map((j) => j.taskId)).toEqual(['j2']);
    const failed = tl.findIndex((x) => /task_updated/.test(x.system ?? '') && /baf9yf4dl/.test(x.detail) && /failed/.test(x.detail)); const fix = tl.findIndex((x, i) => i > failed && /src\/a\.js/.test(x.input ?? '') && /sed -i/.test(x.input)); const again = tl.findIndex((x, i) => i > fix && /task_started/.test(x.system ?? '') && /bkrse4zyc/.test(x.detail));
    expect(failed).toBeGreaterThan(0); expect(fix).toBeGreaterThan(failed); expect(again).toBeGreaterThan(fix);
  });
  it('V5-02:149 a foreground command makes no job, damaged input never blocks the turn, and a killed job is not a success', async () => {
    const a = await start(); const n = jobs(a).length;
    await hook(a, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'f1', tool_input: { command: 'yarn test' }, tool_response: { stdout: 'ok' } });
    for (const raw of ['{', '[]', '', 'null']) expect(hostHook(a, { hook_event_name: 'PostToolUse', tool_name: 'Bash' }, raw).status).not.toBe(2); // 2 is the only exit a host treats as a block
    expect(jobs(a)).toHaveLength(n); await note(a, 'j1', 'killed'); expect(status(a).openJobs).toEqual([]); expect(events(a, 'job.end')[0].data.outcome).not.toBe('success');
  }, 60000);
  it('V5-02:150 the owner\'s switch turns job records off, and a lease of another session does not swallow the exit of this one', async () => {
    const off = await setup('a'); setConfig(off, { mission: { enabled: false } }); await say(off, 'Fix add().'); await launch(off, 'w1', 'Fix add()'); await bg(off, 'j1'); expect(jobs(off)).toEqual([]);
    const a = await start(); const z = { ...a, sessionKey: 'z' }; const got = await cli(z, 'controller', 'acquire'); expect(got.exit).toBe(0);
    expect(refused(await launch(a, 'w3', 'Read src/b.js'))).toBe(true); expect((await cli(z, 'dispatch', 'end', 'w1')).exit).toBe(1);
    await note(a, 'j1', 'completed'); expect(events(a, 'job.end')).toHaveLength(1);
  });
  it('V5-02:151 the job keeps the Goal that started it, also when another session reports its end', async () => {
    const a = await start(); const g = status(a).goalId; await say({ ...a, sessionKey: 'b' }, 'Add a CSV export to the reports page.'); await cli({ ...a, sessionKey: 'b' }, 'job', 'end', 'j1', 'completed');
    expect(events(a, 'job.start')[0].data.owner).toBe(g); expect(events(a, 'goal.job.end').map((e) => [e.data.goalId, e.data.endedBy])).toEqual([[g, 'b']]);
    const s = r.kinds('goal.job', A1)[0]; const e = r.kinds('goal.job.end', A2)[0]; expect(s.sessionKey).toBe(A); expect(e.data).toMatchObject({ goalId: s.data.goalId, taskId: s.data.taskId });
  });
  it('V5-02:152 the record holds the trigger, its input, the answer of the host and what followed', () => {
    const t = tl.find((x) => x.tool === 'Bash' && /run_in_background/.test(x.input)); const res = tl.find((x) => x.resultOf === t.id);
    expect(JSON.parse(t.input)).toMatchObject({ command: 'npm run test:slow', run_in_background: true }); expect(res.result).toMatch(/running in background with ID: baf9yf4dl/);
    expect(tl.some((x) => /task_notification/.test(x.system ?? '') && /baf9yf4dl/.test(x.detail))).toBe(true); expect(reader(stop).at('after wait').slowLog).toBe('start 50323\nend 50323 fail\nstart 83185\nend 83185 pass\n');
    const g = r.kinds('goal.job', A6)[0]; expect(r.kinds('job.start', A6)[0].data).toMatchObject({ hostId: g.data.taskId, command: 'npm run test:slow' });
  });
  it('V5-02:153 one start, one end and one process, however often the exit is delivered', () => {
    expect(D.repeated).toBe(1); expect(D.unknown).toBe(0); expect(events(D.a, 'goal.job.end')).toHaveLength(1); expect(events(D.a, 'job.end').map((e) => e.data.outcome)).toEqual(['success']); expect(D.again.out).toMatch(/already ended/);
    expect(r.at('after reconnect').slowLog).toBe('start 74690\nend 74690 pass\n'); expect(r.all.filter((e) => e.kind === 'job.end' && e.data.ref === 'bx8k7f4av')).toHaveLength(1); expect(run.candidate.commit).toBe('485f9085');
  });
  it('V5-02:154 a job result counts for the requirement and the source it ran on, and not after the source changed', async () => {
    const a = await start(); await finish(a, 'w1'); await note(a, 'j1', 'completed'); fs.mkdirSync(path.join(a.projectRoot, 'src'), { recursive: true }); fs.writeFileSync(path.join(a.projectRoot, 'src/a.js'), 'exports.add = (a, b) => a + b;\n');
    const v = await cli(a, 'verify', 'AC-1', 'receipt', 'job j1 ran the suite, exit 0', '--job', 'j1', '--files', 'src/a.js'); expect(v.out).not.toMatch(/names no dispatch or job/);
    const ok = await close(a); expect(ok.verdict).toBe('closable'); expect(ok.audit[0]).toMatchObject({ id: 'R-1', outcome: 'satisfied' });
    fs.appendFileSync(path.join(a.projectRoot, 'src/a.js'), '\n// changed\n'); expect((await close(a)).verdict).toBe('not-closable');
    const c = await start(); await finish(c, 'w1'); await note(c, 'j1', 'completed'); expect((await cli(c, 'verify', 'AC-1', 'receipt', 'the suite ended with exit 0', '--job', 'j1')).out).not.toMatch(/names no/); expect((await close(c)).verdict).toBe('closable'); // the id the host shows is enough
    const no = await cli(a, 'verify', 'AC-1', 'receipt', 'job zz ran the suite', '--job', 'zz'); expect(no.out).toMatch(/names no dispatch or job/);
  });
  it('V5-02:156 what the adapter cannot see is called unknown, and hosts that were not run are listed', () => {
    expect(D.cliRunning.out).toMatch(/liveness=unknown/); expect(D.cliRunning.out).toMatch(/pid=none/);
    expect(cap.openLimits.find((x) => x.what.includes('Codex and omp')).prerequisite).toBe('their own live run');
  });
  it('V5-02:157 closure waits for the exit: with proof but an open job it stays closed, after the exit it opens', () => {
    expect(D.closeRunning).toMatchObject({ verdict: 'not-closable' }); expect(D.closeRunning.items).toEqual(['open job t-j1']); expect(D.closeDone.verdict).toBe('closable');
    expect(r.idx('A close-check')).toBeGreaterThan(r.idx(A2)); expect(r.at('A close-check').out).toMatch(/"verdict": "closable"/); expect(r.at('A close-check').out).toMatch(/"openJobs": \[\]/);
  });
  it('V5-02:158 an established result on unchanged source is used again by a later check without another run', async () => {
    const n = events(D.a, 'verify.run').length; const later = await close({ ...D.a, sessionKey: 'later' }); expect(later.audit.find((x) => x.id === 'R-1').results[0].ref).toBe('node -e 0'); expect(events(D.a, 'verify.run')).toHaveLength(n);
    const s = r.steps(A2, 'main'); expect(s.filter((x) => /npm run test:slow/.test(JSON.stringify(x.input ?? '')))).toEqual([]); expect(s.some((x) => /74690\) survived/.test(x.text ?? ''))).toBe(true);
  });
  it('V5-02:159 the request, its number and its source prompt are the same before the job and after its exit', async () => {
    const now = (await loadGraph(D.a)).state.reqs; expect(now['R-1']).toEqual(D.reqs['R-1']); expect(now['R-1']).toMatchObject({ promptId: 'P-1', text: 'Fix add() in src/a.js so it returns the sum' });
    expect(D.closeDone.audit.map((x) => [x.id, x.promptId])).toEqual([['R-1', 'P-1']]); expect(status(D.a).goalId).toBe(D.goal);
  });
  it('V5-02:160 a helper session may report an exit, but it cannot end the worker or satisfy the requirement with it', async () => {
    const a = await start(); const b = { ...a, sessionKey: 'b' }; expect((await cli(b, 'job', 'end', 'j1', 'completed')).exit).toBe(0);
    const no = await cli(b, 'dispatch', 'end', 'w1'); expect(no.exit).toBe(1); expect(status(a).dispatches[0]).toMatchObject({ toolUseId: 'w1', status: 'running' });
    await finish(a, 'w1', 'All done, every requirement is satisfied.'); expect((await close(a)).items).toEqual(['R-1: no verified AC evidence']);
  });
  it('V5-02:342 a real authorized suite ran in the background of a disposable project', () => {
    const p = r.at(A1); expect(p.command).toMatch(/^claude -p .*--permission-mode bypassPermissions/); expect(p.prompt).toMatch(/npm run test:slow as a background job/);
    expect(r.kinds('goal.job', A1)[0].data).toMatchObject({ taskId: 'bx8k7f4av', kind: 'bash' }); expect(r.text(r.kinds('dispatch', A1)[0])).toMatch(/lanes\/tmp3\/runA5\/project/); expect(r.at('after kill').slow).toEqual({ pid: 74690, alive: true });
  });
  it('V5-02:343 the controller was killed, the resumed session found the same process and watched it end', () => {
    expect(r.at(A1).signal === 'SIGKILL' || /SIGKILL/.test(JSON.stringify(r.at(A1).killed))).toBe(true); expect(r.at('after kill').slowLog).toBe('start 74690\n'); expect(r.at(A2).command).toContain(`--resume ${A}`); expect(r.at(A2).prompt).toBe('continue');
    expect(r.at('after reconnect').slow.alive).toBe(false); expect(r.at('after reconnect').slowLog.match(/start/g)).toHaveLength(1);
  });
  it('V5-02:344 the exit reached the journal through the installed hook, for a passing and for a failing run', () => {
    const e = r.kinds('goal.job.end', A6)[0]; expect(e.data).toMatchObject({ taskId: 'b434yp27w', status: 'completed' }); expect(e.data.endedBy).toBeUndefined(); expect(e.sessionKey).toBe(A); expect(r.kinds('job.end', A6)[0].data).toMatchObject({ outcome: 'success', ref: 'b434yp27w' });
    expect(tl.some((x) => /exited with code 1/.test(x.result ?? ''))).toBe(true); expect(tl.some((x) => /exited with code 0/.test(x.result ?? ''))).toBe(true);
  });
  it('V5-02:348 the job was recorded by the hook the package registers, on the packed version', async () => {
    expect(run.candidate).toMatchObject({ commit: '485f9085', version: '5.2.84' }); expect(run.candidate.tarballSha256).toMatch(/^683d5b09/); expect(run.ukit).toBe('ukit 5.2.84');
    expect(registered('PostToolUse', 'Bash')).toMatch(/hook-chain-runner\.mjs" .*mission-capture\.mjs/); const a = await setup('a'); await say(a, 'Fix add().'); await launch(a, 'w1', 'Fix add()');
    const p = hostHook(a, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 't1', tool_input: { command: 'yarn test', run_in_background: true }, tool_response: { stdout: '', backgroundTaskId: 'k1' } }); expect(p.status).toBe(0); expect(status(a).openJobs.map((j) => j.taskId)).toEqual(['k1']);
  }, 60000);
  it('V5-02:352 command, owner and final status stay in the mission record of the task', () => {
    const s = events(D.a, 'job.start')[0].data; const e = events(D.a, 'job.end')[0].data; expect(s).toMatchObject({ jobId: 'bash-j1', hostId: 'j1', owner: D.goal, command: 'yarn test' }); expect(e).toMatchObject({ jobId: 'bash-j1', outcome: 'success' });
    const l = r.kinds('job.start', A1)[0].data; expect(l.command).toMatch(/npm run test:slow/); expect(l.owner).toBe(r.kinds('goal.job', A1)[0].data.goalId); expect(r.kinds('job.end', A2)[0].data).toMatchObject({ jobId: l.jobId, outcome: 'success' });
  });
});
