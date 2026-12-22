// @test-size light
// Two host sessions with two Goals in one project. LIVE: v5-b48-l3-journey.json (real `claude -p` sessions on an installed candidate).
// DRIVE: the shipped hook, gate, CLI and store with two session keys. Cases: 24
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanRoots, feed, loadGraph, setup } from '../../mission/_wp3-helpers.js';
import { REPO, bg, cli, close, events, finish, gate, hook, hostHook, launch, load, reader, refused, registered, say, setConfig, status } from './_l3-drive.js';

const cap = load('journey'); const run = cap.runs.run1; const r = reader(run); const { A, B } = run.sessions;
const B1 = 'B1 second session, distinct task'; const A6 = 'A6 explicit resume with a new requirement';
const goalOf = (sid) => r.kinds('goal.activate').filter((e) => e.sessionKey === sid).map((e) => e.data.goalId);
const two = async () => { const a = await setup('a'); const b = { ...a, sessionKey: 'b' }; await say(a, 'Fix add() in src/a.js so it returns the sum.'); await say(b, 'Add a CSV export to the reports page.'); return { a, b }; };
const D = {};

beforeAll(async () => {
  const { a, b } = await two(); D.a = a; D.b = b;
  await launch(a, 'w1', 'Fix add() in src/a.js'); await launch(b, 'x1', 'Build the CSV export in src/csv.js');
  D.goals = [status(a), status(b)]; await finish(b, 'x1');
  D.beforeProof = await close(b); await bg(a, 'j1');
  D.gateRunning = [await gate(a), await gate(b)];
  D.verify = await cli(a, 'verify', 'all', 'test', 'node -e 0', '--run'); await finish(a, 'w1');
  await hook(a, { hook_event_name: 'UserPromptSubmit', prompt: '<task-notification>\n<task-id>j1</task-id>\n<status>completed</status>\n</task-notification>' });
  D.gateProved = [await gate(a), await gate(b)]; D.afterProof = await close(b);
});
afterAll(cleanRoots);

describe('b48 lane 3: existing Goal isolation, live and driven', () => {
  it('V5-02:101 the effect written down before the run is the effect of the current implementation: a second session gets its own Goal beside the first one', () => {
    const want = load('journey-expect').journey.find((x) => x.id === 'isolation').expect;
    expect(want).toContain('is not asked to finish the requirements of A');
    expect(goalOf(A)).toHaveLength(1); expect(goalOf(B)).toHaveLength(1); expect(goalOf(A)[0]).not.toBe(goalOf(B)[0]);
    expect(D.goals[0].goalId).not.toBe(D.goals[1].goalId); expect(D.goals.map((g) => g.dispatches.map((d) => d.toolUseId))).toEqual([['w1'], ['x1']]);
  });
  it('V5-02:108 an open item is handed to the session that owns it by name, and a proved one is handed over as a result', () => {
    expect(D.gateRunning[1].reason).toMatch(/\(R-2\) lack verified.*T-2 Add a CSV export/); expect(D.gateRunning[1].reason).not.toContain('R-1');
    expect(D.gateProved[0].decision).toBe('complete'); expect(D.gateProved[0].systemMessage).toMatch(/1 open requirement\(s\) belong to another session/);
    expect(D.afterProof.audit.find((x) => x.id === 'R-1')).toMatchObject({ outcome: 'satisfied', results: [{ acId: 'AC-1', ref: 'node -e 0' }] });
    expect(D.afterProof.items).toEqual(['R-2: no verified AC evidence']);
  });
  it('V5-02:109 the packaged settings entry leads to the hook that writes the Goal of exactly the calling session', async () => {
    const c = await setup('a'); await say(c, 'Fix add() in src/a.js.'); const n = { ...c, sessionKey: 'new-session' };
    expect(registered('PreToolUse', 'Agent')).toContain('hook-chain-runner.mjs');
    const p = hostHook(n, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'n1', tool_input: { description: 'list', prompt: 'List the exports of src/b.js', subagent_type: 'Explore' } });
    expect(p.status).toBe(0);
    expect(events(c, 'dispatch').map((e) => [e.sessionKey, e.data.toolUseId])).toEqual([['new-session', 'n1']]);
    expect(status(n).goalId).toBeTruthy(); expect(status(c)).toBeNull();
    const live = r.kinds('dispatch', B1).find((e) => e.sessionKey === B); const step = r.steps(B1, 'main').find((s) => s.tool === 'Agent');
    expect(r.text(live)).toContain(step.id);
  }, 60000);
  it('V5-02:110 the installed run and the source drive write the same Goal record through the same event kind', () => {
    const live = r.kinds('goal.activate').find((e) => e.sessionKey === B); const mine = events(D.b, 'goal.activate').find((e) => e.sessionKey === 'b');
    expect(Object.keys(live.data).sort()).toEqual(Object.keys(mine.data).filter((k) => k !== 'v').sort());
    expect(live.data).toMatchObject({ sessionKey: B, support: { mode: mine.data.support.mode, operation: 'dispatchStart' } });
  });
  it('V5-02:111 a STOP or a lower limit that arrives after the choice and before the launch decides, not the earlier state', async () => {
    const { a, b } = await two(); expect(refused(await launch(b, 'x1', 'Build the CSV export'))).toBe(false); await finish(b, 'x1');
    await say(a, 'STOP. Stop all work on this task now.');
    const no = await launch(b, 'x2', 'Build the CSV export again'); expect(refused(no)).toBe(true); expect(no.stdout).toContain('Owner STOP');
    const live = r.at('B dispatch while A stopped'); expect(live.exit).toBe(1); expect(live.out).toMatch(/dispatch b2 REFUSED/);
  });
  it('V5-02:112 the wider reach of a STOP was looked at again and kept, with the owner decision it needs written down', async () => {
    const o = cap.openLimits.find((x) => x.what.includes('refuses a new dispatch of session B'));
    expect(o.decision).toMatch(/weaken the owner's STOP/); expect(o.prerequisite).toMatch(/owner decision/);
    const { a, b } = await two(); await say(a, 'STOP. Stop all work on this task now.'); expect(refused(await launch(b, 'x2', 'Build the export'))).toBe(true);
    expect(events(a, 'goal.stop', 'goal.resume').map((e) => e.kind)).not.toContain('goal.resume');
  });
  it('V5-02:113 the change for isolation is one shipped file, and the record agrees with git where history is present', () => {
    const c = cap.changes.find((x) => x.commit === '6e8c7366'); expect(c.files).toHaveLength(1);
    expect(c.files[0].file).toMatch(/stop-coordinator\.mjs$/); expect(c.why).toMatch(/session B asked to finish the requirements of session A/);
    let out = null; try { out = execFileSync('git', ['show', '--numstat', '--format=', c.commit, '--', 'src', 'bin', 'template_project'], { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* shallow clone */ }
    if (out !== null) expect(out).toBe(`${c.files[0].added}\t${c.files[0].removed}\t${c.files[0].file}`);
    expect(fs.readFileSync(path.join(REPO, c.files[0].file), 'utf8')).toContain('otherSessionReqs');
  });
  it('V5-02:114 the mission journal produces the proof; status text and gate text only point at it', () => {
    const v = events(D.a, 'verify.run').at(-1); expect(v.data).toMatchObject({ command: 'node -e 0' }); expect(v.data.producer.session).toBeTruthy(); expect(v.data.evidenceOwner).toBeTruthy();
    expect(D.afterProof.audit.find((x) => x.id === 'R-1').results[0].ref).toBe(v.data.command);
    const live = r.kinds('verify.run', B1)[0]; expect(r.text(live)).toMatch(/"evidenceOwner"/); expect(r.text(live)).toContain('T-7');
  });
  it('V5-02:115 a session that was never there reads request, owner, open item and proof from disk and can go on', async () => {
    const c = { ...D.a, sessionKey: 'later' }; const g = await loadGraph(c);
    expect(g.state.reqs['R-2']).toMatchObject({ promptId: 'P-2', text: 'Add a CSV export to the reports page' });
    const end = await close(c); expect(end.audit.find((x) => x.id === 'R-1').results[0].ref).toBe('node -e 0'); expect(end.items).toContain('R-2: no verified AC evidence');
    expect(events(c, 'dispatch').map((e) => e.sessionKey)).toEqual(['a', 'b']);
  });
  it('V5-02:116 a second session is ready exactly when no STOP holds and a worker place is free', async () => {
    const { a, b } = await two(); setConfig(a, { orchestration: { maxConcurrentSubagents: 1 } });
    expect(refused(await launch(b, 'x1', 'Build the export'))).toBe(false); expect(refused(await launch(b, 'x2', 'Write the export notes'))).toBe(true);
    await finish(b, 'x1'); expect(refused(await launch(b, 'x3', 'Write the export notes'))).toBe(false); await finish(b, 'x3');
    await say(a, 'STOP. Stop all work on this task now.'); expect(refused(await launch(b, 'x4', 'Write the export notes'))).toBe(true);
  });
  it('V5-02:117 a prompt stored by an older version without a session stays everybody\'s work', async () => {
    const a = await setup('a'); await feed({ ...a, sessionKey: undefined }, 'Fix add() in src/a.js so it returns the sum.'); const b = { ...a, sessionKey: 'b' };
    await say(b, 'Add a CSV export to the reports page.'); const g = await gate(b);
    expect(g.reason).toContain('R-1'); expect(g.reason).toContain('R-2');
  });
  it('V5-02:118 a fence that hits both sessions is lifted for both by one recorded owner resume', async () => {
    const { a, b } = await two(); await launch(a, 'w1', 'Fix add() in src/a.js'); await finish(a, 'w1'); await say(a, 'STOP. Stop all work on this task now.');
    expect(refused(await launch(b, 'x1', 'Build the export'))).toBe(true);
    await say(a, 'Resume the task and finish it.');
    expect(events(a, 'goal.resume')).toHaveLength(1); expect(refused(await launch(b, 'x2', 'Build the export'))).toBe(false);
    expect(r.kinds('goal.resume', A6)).toHaveLength(1);
  });
  it('V5-02:119 damaged, empty and session-less hook input still ends with exit 0 and leaves both Goals as they were', async () => {
    const before = [status(D.a).goalId, status(D.b).goalId]; const pre = { hook_event_name: 'PreToolUse', tool_name: 'Agent' };
    for (const raw of ['', '{', '[]', 'null']) expect(hostHook(D.a, pre, raw).status).toBe(0);
    expect([status(D.a).goalId, status(D.b).goalId]).toEqual(before);
  }, 60000);
  it('V5-02:120 the owner\'s own host limit is honoured for both sessions, and one session cannot end the worker of the other', async () => {
    const { a, b } = await two(); setConfig(a, { orchestration: { hostSubagentLimits: { claude: 1 } } });
    await launch(a, 'w1', 'Fix add() in src/a.js'); const no = await launch(a, 'w2', 'Read src/b.js'); expect(no.stdout).toContain('(claude host limit)');
    const end = await cli(b, 'dispatch', 'end', 'w1'); expect(end.out).toMatch(/another session|owner|foreign/i);
    expect(status(a).dispatches.find((d) => d.toolUseId === 'w1').status).toBe('running');
  });
  it('V5-02:309 every line written before the run has a judgement with its result, and what was not covered is named', () => {
    const ids = load('journey-expect').journey.map((x) => x.id); expect(cap.judgement.map((j) => j.id)).toEqual(ids);
    for (const j of cap.judgement) { expect(typeof j.met).toBe('boolean'); expect(j.observed.length).toBeGreaterThan(30); }
    expect(cap.scope.notCovered).toEqual(expect.arrayContaining(['Windows', 'Linux', 'Codex', 'omp', 'a linked worktree']));
    expect(Date.parse(run.phases[0].at)).toBeGreaterThan(Date.parse('2026-12-22T11:11:34Z'));
  });
  it('V5-02:311 a refused, a waiting and an unfinished state each carry their own reason', () => {
    expect(r.at('A dispatch while stopped').out).toMatch(/late1 REFUSED - Owner STOP is in effect/);
    expect(D.gateRunning[0].systemMessage).toMatch(/waiting on 1 background job\(s\) of this session \(j1\); 1 requirement\(s\) stay open/);
    expect(D.beforeProof).toMatchObject({ verdict: 'not-closable', status: 'unverified' }); expect(D.beforeProof.items).toContain('R-2: no verified AC evidence');
  });
  it('V5-02:313 the two sessions ran the installed package, not the source tree', () => {
    expect(run.candidate.tarballSha256).toMatch(/^[0-9a-f]{64}$/); expect(run.ukit).toBe(`ukit ${run.candidate.version}`);
    for (const l of ['B dispatch while A stopped', 'A close']) expect(r.at(l).command).toMatch(/^ukit mission --session /);
    for (const l of ['A1 long request, controller killed while job runs', B1]) expect(r.at(l).command).toMatch(/^claude -p /);
    expect(r.at(A6).steps.some((s) => /ukit mission verify/.test(JSON.stringify(s.input ?? '')))).toBe(true);
  });
  it('V5-02:314 a requirement added to the first task leaves the Goal and the open work of the second as they were', async () => {
    const { a, b } = await two(); await launch(a, 'w1', 'Fix add()'); await finish(a, 'w1'); await launch(b, 'x1', 'Build the export'); const g0 = (await loadGraph(b)).state.reqs['R-2'];
    await say(a, 'Also add a sub() function to src/a.js that returns the difference.');
    expect((await loadGraph(b)).state.reqs['R-2']).toEqual(g0); expect(status(b)).toMatchObject({ stopped: null, dispatches: [{ toolUseId: 'x1', status: 'running' }] });
    const own = await gate(b); expect(`${own.reason ?? ''}${own.systemMessage ?? ''}`).not.toContain('sub()');
    expect(goalOf(B)).toHaveLength(1); expect(r.kinds('req.add', A6).length).toBeGreaterThan(0);
  });
  it('V5-02:315 a finished worker alone does not count: the item stays open until a command with a result is recorded', () => {
    expect(events(D.b, 'dispatch.end').some((e) => e.data.toolUseId === 'x1' && e.data.status === 'completed')).toBe(true);
    expect(D.beforeProof.audit.find((x) => x.id === 'R-2').outcome).toBe('unverified'); expect(D.afterProof.audit.map((x) => x.outcome)).toEqual(['satisfied', 'unverified']);
  });
  it('V5-02:316 the text a session sees names the item and the next step, and the close-check names the rest', () => {
    expect(D.gateRunning[1].reason).toMatch(/Next: T-2 Add a CSV export to the reports page/); expect(D.verify.out).toMatch(/belong to another session's request and were left to it/);
    expect(D.verify.out).toContain('verified AC-1'); expect(D.afterProof.items).toEqual(['R-2: no verified AC evidence']);
    expect(r.at('A close').out).toContain('closable (12/12 requirement(s) satisfied)');
  });
  it('V5-02:317 two real host sessions in the disposable project ran at the same time under the stated policy', () => {
    const s = r.at(B1); expect(run.hostVersion).toMatch(/^2\.1\.\d+/); expect(s.command).toContain('--permission-mode bypassPermissions'); expect(cap.scope.policy).toContain('bypassPermissions');
    expect(s.exit).toBe(0); expect(s.steps.filter((x) => x.by === 'subagent' && x.tool).every((x) => x.tool === 'Read')).toBe(true);
    const mine = r.all.filter((e) => e.sessionKey === B).map((e) => e.ts); expect(r.all.some((e) => e.sessionKey === A && e.ts > Math.min(...mine) && e.ts < Math.max(...mine))).toBe(true);
  });
  it('V5-02:318 killing, stopping and changing files happened only in the throw-away project', () => {
    expect(r.at('A1 long request, controller killed while job runs')).toMatchObject({ killed: 'controller SIGKILL', signal: 'SIGKILL' });
    for (const p of run.phases.filter((x) => x.steps)) for (const s of p.steps.filter((x) => ['Edit', 'Write'].includes(x.tool))) expect(JSON.stringify(s.input)).toMatch(/<work>\/op48\/lanes\/tmp3\/runA5\/project\/src\//);
    const files = [...r.at('final').diff.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1]); expect(files.sort()).toEqual(['src/a.js', 'src/b.js']);
  });
  it('V5-02:319 what was not seen is listed with the exact thing it needs, not as passed', () => {
    const q = cap.openLimits.find((x) => /Queueing of the second session/.test(x.what)); expect(q).toMatchObject({ decision: 'left unobserved in this run' }); expect(q.prerequisite).toMatch(/second task writes a file the first one holds/);
    expect(cap.judgement.find((j) => j.id === 'isolation').observed).not.toMatch(/queue/i); expect(cap.openLimits.every((x) => x.prerequisite.length > 3)).toBe(true);
  });
  it('V5-02:320 moving the project directory of a running task keeps both Goals, the proof and the open item usable', async () => {
    const { a, b } = await two(); await launch(a, 'w1', 'Fix add()'); await finish(a, 'w1'); await launch(b, 'x1', 'Build the export'); await cli(a, 'verify', 'all', 'test', 'node -e 0', '--run');
    const before = [status(a).goalId, status(b).goalId]; const moved = path.join(a.projectRoot, '..', `${path.basename(a.projectRoot)}-moved`); fs.renameSync(a.projectRoot, moved);
    try {
      const [ma, mb] = [a, b].map((x) => ({ ...x, projectRoot: moved })); expect([status(ma).goalId, status(mb).goalId]).toEqual(before);
      expect(status(mb).dispatches[0]).toMatchObject({ toolUseId: 'x1', status: 'running' }); expect((await close(ma)).audit.map((x) => x.outcome)).toEqual(['satisfied', 'unverified']);
      expect((await gate(ma)).decision).toBe('complete'); expect(refused(await launch(mb, 'x2', 'Write the export notes'))).toBe(false);
    } finally { fs.renameSync(moved, a.projectRoot); }
  });
});
