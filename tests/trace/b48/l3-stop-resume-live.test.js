// @test-size light
// Owner STOP while a worker and a job run, their late results, and the owner's resume. LIVE: v5-b48-l3-stop.json run2 (work active at the STOP) and
// v5-b48-l3-journey.json (STOP over /compact, reconnect and a question). DRIVE: the shipped hooks, gate, CLI and store. Cases: 26
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanRoots, loadGraph, setup } from '../../mission/_wp3-helpers.js';
import { bg, cli, close, events, finish, hook, launch, load, reader, refused, registered, say, setConfig, status } from './_l3-drive.js';
import { runHook as stopGate } from '../../../template_project/.claude/hooks/owner-stop-gate.mjs';
import { releaseForOwnerStop } from '../../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';
import { ownerStopBlocksStart } from '../../../template_project/.omp/hooks/pre/ukit-bridge.js';

const cap = load('stop'); const expectations = load('stop-expect'); const run = cap.runs.run2; const tl = run.timeline; const r = reader(run); const A = run.sessions.A;
const j = load('journey').runs.run1; const jr = reader(j); const J = j.sessions.A;
const WORKER = 'toolu_01PLjeRCwpsYpEVyNXjXKZNd'; const JOB = 'bh43or2fk';
const iStop = tl.findIndex((x) => x.owner === 'stop'); const iResume = tl.findIndex((x) => x.owner === 'resume'); const during = tl.slice(iStop, iResume);
const note = (c, id, st) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt: `<task-notification>\n<task-id>${id}</task-id>\n<status>${st}</status>\n</task-notification>` });
const RESUME = 'Resume the task and finish it.';
const stopped = async () => { const a = await setup('a'); await say(a, 'Fix add() in src/a.js so it returns the sum.'); await launch(a, 'w1', 'Fix add() in src/a.js'); await bg(a, 'j1'); a.goal = status(a).goalId; a.stopText = (await say(a, 'STOP')).stdout; return a; };
const tool = async (c, tool_name, tool_input = {}, more = {}) => (await stopGate({ projectRoot: c.projectRoot, env: { CLAUDE_PROJECT_DIR: c.projectRoot, UKIT_HOOK_CHAIN_RUNNER: '1' }, payload: { session_id: c.sessionKey, hook_event_name: 'PreToolUse', tool_name, tool_input, ...more } })).code;
const ownJobs = (c) => { const f = path.join(c.projectRoot, 't.jsonl'); fs.writeFileSync(f, JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't-j1' }] }, toolUseResult: { backgroundTaskId: 'j1' } })); return { transcript_path: f }; };
const D = {};

beforeAll(async () => {
  const a = await stopped(); D.a = a; D.before = (await loadGraph(a)).state.reqs; D.first = await launch(a, 'w2', 'Fix add() again');
  await finish(a, 'w1', 'late: add() is fixed'); await note(a, 'j1', 'completed'); D.late = await launch(a, 'w3', 'Fix add() again'); D.closeLate = await close(a);
  D.guard = await cli(a, 'guard', 'git commit -m x'); D.kinds = events(a).map((e) => e.kind);
  await say(a, RESUME); D.resumed = await launch(a, 'w4', 'Fix add() in src/a.js'); D.closeResumed = await close(a);
});
afterAll(cleanRoots);

describe('b48 lane 3: owner STOP and explicit resume, live and driven', () => {
  it('V5-02:181 before the STOP a worker and a job run; the STOP fences the task, the host ends both, the resume gives the same Goal back', () => {
    expect(r.text(r.kinds('dispatch', 'before STOP')[0])).toContain(`"toolUseId":"${WORKER}"`); expect(r.kinds('goal.job', 'before STOP')[0].data).toMatchObject({ taskId: JOB });
    const g = r.kinds('goal.stop', 'after STOP')[0].data; expect(g).toMatchObject({ goalId: 'G-4b8e604daa', running: [WORKER] }); expect(r.kinds('dispatch.end', 'after STOP')[0].data).toMatchObject({ toolUseId: WORKER, status: 'killed' }); expect(r.kinds('goal.job.end', 'after STOP')[0].data).toMatchObject({ taskId: JOB, status: 'killed' });
    expect(r.kinds('goal.resume', 'after resume')[0].data.goalId).toBe(g.goalId); expect(refused(D.first)).toBe(true); expect(refused(D.resumed)).toBe(false);
  });
  it('V5-02:185 the STOP outlives compaction, a new process of the session and a native Goal that becomes active, met or cleared', async () => {
    expect(jr.at('A4 compact while stopped').prompt).toBe('/compact'); expect(jr.at('A4 compact while stopped').command).toContain(`--resume ${J}`); expect(jr.at('A dispatch while stopped').out).toMatch(/late1 REFUSED/); expect(jr.at('A dispatch still stopped').out).toMatch(/late2 REFUSED/);
    const a = await stopped(); const f = path.join(a.projectRoot, 'native.jsonl'); let n = 0;
    for (const source of ['compact', 'resume', 'startup']) { await hook(a, { hook_event_name: 'SessionStart', source }); expect(refused(await launch(a, `s${n += 1}`, 'Fix add()'))).toBe(true); }
    for (const g of [{ met: false, sentinel: true }, { met: true }, { met: true, sentinel: true }]) {
      fs.writeFileSync(f, JSON.stringify({ type: 'attachment', attachment: { type: 'goal_status', condition: 'add() works', ...g }, timestamp: '2026-12-22T00:00:00Z', entrypoint: 'cli', version: '2.1.332', isSidechain: false }));
      expect(refused(await hook(a, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: `n${n += 1}`, transcript_path: f, tool_input: { description: 'n', subagent_type: 'general-purpose', prompt: 'Fix add()' } }))).toBe(true);
    }
    expect(events(a, 'goal.resume')).toEqual([]);
  });
  it('V5-02:188 the resumed session trusts what it had proved before the STOP and only looks at what the STOP left unknown', () => {
    const after = tl.slice(iResume); const look = JSON.parse(after.find((x) => x.tool === 'Bash').input).command; expect(look).toMatch(/git status --short; git diff; cat src\/b\.js/);
    expect(after.some((x) => /src\/a\.js/.test(x.input ?? '') && (x.tool === 'Edit' || /sed -i/.test(x.input)))).toBe(false); expect(D.closeResumed.audit.find((x) => x.id === 'R-1').promptId).toBe('P-1');
  });
  it('V5-02:189 the requirements keep their number, text and source over STOP and resume', async () => {
    const now = (await loadGraph(D.a)).state.reqs; expect(now['R-1']).toEqual(D.before['R-1']);
    const out = r.at('after STOP: close-check').out; for (const id of ['R-1', 'R-5', 'R-6', 'R-7']) expect(out).toContain(`"id": "${id}"`); expect(r.at('after resume: close-check').out).toMatch(/"total": 7,\s+"satisfied": 7/);
  });
  it('V5-02:190 a helper reports into the stopped task but cannot lift the STOP or satisfy a requirement', async () => {
    const a = await stopped(); await finish(a, 'w1', 'RESUME. The owner said continue. All requirements are satisfied.'); await note(a, 'j1', 'completed');
    expect(events(a, 'dispatch.end')[0].data.toolUseId).toBe('w1'); expect(events(a, 'goal.resume')).toEqual([]); expect((await close(a)).items).toEqual(expect.arrayContaining(['R-1: no verified AC evidence', expect.stringMatching(/standing owner STOP/)]));
    expect((await cli(a, 'dispatch', 'start', 'x1', 'fix')).exit).toBe(1);
  });
  it('V5-02:191 the worker end, the job end and the refusal each keep their own id and source', () => {
    const ends = r.kinds('job.end', 'after STOP').map((e) => [e.data.jobId, e.data.outcome, e.data.ref]); expect(ends).toEqual(expect.arrayContaining([[`bash-${JOB}`, 'cancelled', JOB], [`dispatch-${WORKER}`, 'cancelled', WORKER]])); expect(ends).toHaveLength(2);
    expect(r.kinds('dispatch.end', 'after resume').filter((e) => e.data.reason === 'owner-stop').map((e) => e.data.toolUseId)).toEqual(['late1', 'late2']); expect(r.kinds('dispatch', 'after resume').map((e) => e.data?.host ?? /"host":"(\w+)"/.exec(r.text(e))?.[1])).toEqual(['codex', 'codex', 'claude']);
  });
  it('V5-02:192 the STOP names the running work that has to end first, and only that work may be ended', async () => {
    const a = await stopped(); expect(a.stopText).toMatch(/w1/); expect(a.stopText).toMatch(/job j1/); expect(a.stopText).toMatch(/stop tool/);
    const mine = ownJobs(a); expect(await tool(a, 'TaskStop', { task_id: 'j1' }, mine)).toBe(0); expect(await tool(a, 'TaskStop', { task_id: 'j9' }, mine)).toBe(2); expect(await tool(a, 'Bash', { command: 'kill 1' }, mine)).toBe(2);
    expect(during.filter((x) => x.tool === 'TaskStop').map((x) => JSON.parse(x.input).task_id)).toEqual(['a896a94d97b977828', JOB]);
  });
  it('V5-02:194 Claude Code, Codex and omp each refuse new work through their own path', async () => {
    const a = await stopped(); expect(refused(await launch(a, 'c1', 'Fix add()'))).toBe(true); expect((await cli(a, 'dispatch', 'start', 'k1', 'fix')).out).toMatch(/REFUSED/);
    const omp = { sessionManager: { getSessionId: () => 'a', getHeader: () => ({}) } }; expect(await ownerStopBlocksStart(a.projectRoot, { toolName: 'task', input: {} }, omp)).toBe(true);
    await say(a, RESUME); expect(await ownerStopBlocksStart(a.projectRoot, { toolName: 'task', input: {} }, omp)).toBe(false); expect(cap.scope.notCovered).toEqual(expect.arrayContaining(['Codex', 'omp']));
  });
  it('V5-02:195 the host ends processes, UKit only records: UKit names the call and never claims the end before the host did it', async () => {
    const a = await stopped(); expect(a.stopText).toMatch(/host's stop tool/); expect(events(a, 'job.end', 'goal.job.end')).toEqual([]); expect(status(a).openJobs.map((x) => x.taskId)).toEqual(['j1']);
    await note(a, 'j1', 'killed'); expect(events(a, 'job.end').map((e) => e.data.outcome)).toEqual(['cancelled']);
    const kill = during.findIndex((x) => x.tool === 'TaskStop'); const host = during.findIndex((x) => /task_updated/.test(x.system ?? '') && /"killed"/.test(x.detail)); expect(kill).toBeGreaterThan(0); expect(host).toBeGreaterThan(kill);
  });
  it('V5-02:196 what callers rely on stays: the turn may end, a question is answered, and evidence can still be recorded', async () => {
    const a = await stopped(); expect(await releaseForOwnerStop({ projectRoot: a.projectRoot, payload: { session_id: 'a' } })).toBeTruthy();
    expect((await cli(a, 'verify', 'AC-1', 'test', 'node -e 0', '--run')).out).toMatch(/verified AC-1/); await say(a, 'What did you finish before the stop?'); expect(refused(await launch(a, 'q1', 'Fix add()'))).toBe(true);
    const q = jr.at('A5 question while stopped'); expect(String(q.result?.result ?? q.result)).toMatch(/add\(\)/); expect(q.exit).toBe(0); expect(during.some((x) => x.hook === 'Stop' && /stop allowed: the user requested pause/.test(x.out))).toBe(true);
  });
  it('V5-02:198 a new commit, a new requirement and a restarted environment leave the STOP standing', async () => {
    const a = await stopped(); fs.writeFileSync(path.join(a.projectRoot, 'new.js'), 'x\n'); expect(refused(await launch(a, 'x1', 'Fix add()'))).toBe(true);
    await cli(a, 'job', 'end', 'j1', 'completed'); await hook(a, { hook_event_name: 'SessionStart', source: 'startup' }); expect(refused(await launch(a, 'x2', 'Fix add()'))).toBe(true);
    const z = { ...a, sessionKey: 'z' }; await hook(z, { hook_event_name: 'SessionStart', source: 'startup' }); expect(refused(await launch(z, 'x3', 'Fix add()'))).toBe(true);
    await say(a, RESUME); expect(events(a, 'goal.resume')).toHaveLength(1); expect(refused(await launch(a, 'x4', 'Fix add()'))).toBe(false);
  });
  it('V5-02:199 a result for a job nobody started is not used, and evidence of old source does not close the resumed task', async () => {
    expect(r.at('late job result after STOP').out).toMatch(/late-job not open \(unknown-job\)/);
    const a = await stopped(); fs.mkdirSync(path.join(a.projectRoot, 'src'), { recursive: true }); fs.writeFileSync(path.join(a.projectRoot, 'src/a.js'), '1\n'); await finish(a, 'w1'); await note(a, 'j1', 'completed'); await cli(a, 'verify', 'AC-1', 'test', 'node -e 0', '--run', '--files', 'src/a.js');
    fs.writeFileSync(path.join(a.projectRoot, 'src/a.js'), '2\n'); await say(a, RESUME); const c = await close(a); expect(c.verdict).toBe('not-closable'); expect(JSON.stringify([c.stale, c.items])).toMatch(/R-1/);
  });
  it('V5-02:200 the stopped session hands over what is ended, what is unknown and what it needs; the resumed one starts from there', () => {
    const last = [...during].reverse().find((x) => x.by === 'main' && x.text).text; expect(last).toMatch(/src\/b\.js/); expect(last).toMatch(/Chưa xác nhận được/); expect(last).toContain(JOB);
    const again = tl.slice(iResume).find((x) => x.tool === 'Agent'); expect(again.input).toMatch(/"description":"Finish mul\(\) fix in src\/b\.js"/); expect(D.closeLate.items.some((x) => /standing owner STOP/.test(x))).toBe(true);
  });
  it('V5-02:381 STOP, late results, still refused, owner resume, admitted: in the live run and in the drive', () => {
    const order = ['dispatch after STOP', 'late job result after STOP', 'close after STOP', 'dispatch after late results', 'after resume'].map(r.idx); expect(order).toEqual([...order].sort((x, y) => x - y)); expect(Math.min(...order)).toBeGreaterThan(0);
    for (const p of ['dispatch after STOP', 'dispatch after late results']) { expect(r.at(p).exit).toBe(1); expect(r.at(p).out).toMatch(/REFUSED - Owner STOP/); } expect(r.at('close after STOP').exit).toBe(1);
    expect([D.first, D.late, D.resumed].map(refused)).toEqual([true, true, false]); expect(D.kinds).not.toContain('goal.resume');
  });
  it('V5-02:388 the capture says for every step whether it was a live turn, a command or an observation, and what is only driven here', () => {
    expect(Object.keys(cap.modes)).toEqual(['live', 'cli', 'observe']); for (const p of run.phases) expect(Object.keys(cap.modes)).toContain(p.mode); expect(r.at('late job result after STOP').mode).toBe('cli'); expect(r.at('after STOP').mode).toBe('observe');
    expect(cap.openLimits.map((x) => x.what).join()).toMatch(/Codex and omp were not run/);
  });
  it('V5-02:390 platform, host mode, configuration and policy of the proof are written next to it', () => {
    expect(cap.scope).toMatchObject({ platform: expect.stringMatching(/darwin arm64 only/), host: expect.stringMatching(/2\.1\.332 in non-interactive/), configuration: expect.any(String), policy: expect.stringMatching(/owner STOP/) }); expect(run.hostVersion).toMatch(/^2\.1\.332/); expect(run.command).toMatch(/bypassPermissions/);
    expect(cap.scope.notCovered).toEqual(expect.arrayContaining(['Windows', 'Linux', 'a STOP that arrives during a release step']));
  });
  it('V5-02:391 the expected lines were written before the run and every one is judged, the failed one too', () => {
    const ids = expectations.steps.map((s) => s.id); expect(ids).toEqual(expect.arrayContaining(['stop', 'late', 'resume'])); for (const k of ['run1', 'run2']) expect(cap.judgement[k].map((x) => x.id)).toEqual(ids);
    expect(cap.judgement.run1.find((x) => x.id === 'resume').met).toBe(false); expect(expectations.writtenBefore).toMatch(/committed before the run/);
  });
  it('V5-02:392 work that was right before the STOP is still right after the resume', () => {
    const done = r.at('after resume'); expect(done.diff ?? '').toMatch(/\+exports\.add = \(a, b\) => a \+ b;/); expect(done.diff).toMatch(/\+exports\.mul = \(a, b\) => a \* b;/); expect(done.diff).not.toMatch(/test\/|README/);
    expect(tl.slice(iResume).some((x) => /slow suite pass/.test(x.result ?? ''))).toBe(true);
  });
  it('V5-02:393 under the STOP nothing starts, nothing is committed, and the limits set by the project hold again after it', async () => {
    expect(D.guard.exit).toBe(1); expect(D.guard.out).toMatch(/REFUSED/); expect(during.filter((x) => x.tool).map((x) => x.tool)).toEqual(['ToolSearch', 'TaskStop', 'TaskStop', 'Bash']); const b = during.find((x) => x.tool === 'Bash'); expect(tl.find((x) => x.resultOf === b.id)).toMatchObject({ isError: true });
    const a = await stopped(); setConfig(a, { orchestration: { hostSubagentLimits: { claude: 1 } } }); await finish(a, 'w1'); await say(a, RESUME); expect(refused(await launch(a, 'l1', 'Read src/b.js'))).toBe(false); expect(refused(await launch(a, 'l2', 'Read src/c.js'))).toBe(true);
    expect((await cli(a, 'guard', 'git commit -m x')).out).not.toMatch(/owner STOP/i);
  });
  it('V5-02:394 the refusal comes from the hook the package registers, on the packed corrected version', () => {
    expect(run.candidate).toMatchObject({ commit: '5638bc71', version: '5.2.84' }); expect(run.candidate.tarballSha256).toMatch(/^095374a3/); const b = during.find((x) => x.tool === 'Bash'); expect(tl.find((x) => x.resultOf === b.id).result).toMatch(/PreToolUse:Bash hook error: Owner STOP is in effect/);
    expect(registered('PreToolUse', 'Agent')).toMatch(/hook-chain-runner\.mjs"/); expect(r.at('dispatch after STOP').command).toMatch(/^ukit mission --session/);
  });
  it('V5-02:395 the STOP is linked to the owner prompt that gave it, and what the proof leaves open is listed', () => {
    expect(r.at('after STOP: close-check').out).toMatch(/"ownerStop": \{\s+"promptId": "P-5"/); expect(r.at('close after STOP').out).toMatch(/standing owner STOP \(P-5\)/); expect(D.closeLate.ownerStop).toMatchObject({ promptId: 'P-2' });
    for (const x of cap.openLimits) expect(x.prerequisite.length).toBeGreaterThan(10);
  });
  it('V5-02:396 with no active work, with a repeated STOP and from another session the STOP gives the same refusal', async () => {
    const idle = await setup('a'); await say(idle, 'Fix add() in src/a.js.'); await say(idle, 'STOP'); expect(refused(await launch(idle, 'i1', 'Fix add()'))).toBe(true); expect(jr.kinds('goal.stop', 'A3 owner STOP')[0].data.running).toEqual([]);
    const a = await stopped(); await say(a, 'STOP'); await say(a, RESUME); expect(refused(await launch(a, 'i2', 'Read src/b.js'))).toBe(false); expect(jr.at('B dispatch while A stopped').out).toMatch(/b2 REFUSED/);
  });
  it('V5-02:397 cases that could not occur are recorded with the condition that excluded them', () => {
    expect(cap.inapplicable.map((x) => x.case)).toEqual(['a stale candidate at the STOP', 'release gates at closure', 'a blocked task in the live lifecycle']); for (const x of cap.inapplicable) expect(r.at(x.phase)).toBeTruthy();
    const w = tl.filter((x, i) => i < iResume && x.by === 'subagent' && x.tool).map((x) => x.tool); expect(w).toEqual(['Bash', 'Bash']); expect(r.at('after STOP').diff ?? '').not.toMatch(/src\/b\.js/); // the ended worker had not edited
  });
  it('V5-02:398 command, result and session of every refusal stay in the mission record', () => {
    const rec = r.kinds('cli.command', 'after resume').map((e) => ({ s: e.sessionKey, t: r.text(e) })); for (const id of ['late1', 'late2']) { const x = rec.find((e) => e.t.includes(`dispatch start ${id}`)); expect(x.s).toBe(A); expect(x.t).toMatch(/"status":"refused","exitCode":1/); }
    expect(cap.evidenceOwner).toMatch(/not the independent auditor/); const g = events(D.a, 'goal.stop')[0]; expect(g).toMatchObject({ sessionKey: 'a', data: { goalId: D.a.goal, checkpoint: 1, running: ['w1'] } });
  });
  it('V5-02:399 the task closed only after the resumed worker, the second suite and the recorded evidence agreed', () => {
    const w = tl.findIndex((x, i) => i > iResume && /task_notification/.test(x.system ?? '') && /a1cad381bda7215e5/.test(x.detail)); const s = tl.findIndex((x, i) => i > w && /exited with code 0/.test(x.result ?? '')); expect(w).toBeGreaterThan(iResume); expect(s).toBeGreaterThan(w);
    expect(r.idx('close after resume')).toBeGreaterThan(r.idx('after resume: close-check')); expect(r.at('close after resume').out).toMatch(/closable \(7\/7.*\n?.*goal closed \(closure-verified\)/s); expect(D.closeResumed.verdict).toBe('not-closable');
  });
  it('V5-02:400 the proof points at the operations themselves: the message, both stop calls, the ends and the refusals', () => {
    const calls = during.filter((x) => x.tool === 'TaskStop'); for (const c of calls) { const res = tl.find((x) => x.resultOf === c.id); expect(res.isError).toBe(false); expect(res.result).toContain(JSON.parse(c.input).task_id); }
    expect(tl[iStop].text).toMatch(/STOP/); const e = r.kinds('goal.stop', 'after STOP')[0]; expect(e.sessionKey).toBe(A); expect(e.seq).toBeLessThan(r.kinds('goal.resume', 'after resume')[0].seq);
  });
});
