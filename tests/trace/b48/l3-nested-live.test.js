// @test-size light
// One task with a worker, a background suite and a nested Sol plan review: every part hangs on the same Goal and returns by its own path.
// LIVE: v5-b48-l3-nested.json (real `claude -p` /ukit:sol-review with a logged-in Codex reviewer). DRIVE: the shipped hook, command and store. Cases: 13
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { recordGoalWork } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { bg, cli, close, events, finish, hook, launch, load, reader, say, status } from './_l3-drive.js';

const cap = load('nested'); const run = cap.runs.run1; const r = reader(run); const L = 'S1 sol-review'; const { A } = run.sessions;
const first = (kind, label = L) => r.kinds(kind, label)[0]; const field = (e, k) => new RegExp(`"${k}":\\s*"?([^",}]+)`).exec(r.text(e))?.[1];
const main = r.steps(L, 'main'); const sub = r.steps(L, 'subagent'); const step = (re) => main.findIndex((s) => re.test(JSON.stringify(s.input ?? '')));
const kindsOf = (rd, label, s) => rd.all.filter((e) => e.phase === label && (e.sessionKey === s));
const X = {};
beforeAll(async () => {
  const c = await setup('a'); const b = { ...c, sessionKey: 'b' }; X.c = c; await say(c, 'Fix add() in src/a.js so it returns the sum.'); await say(b, 'Add a CSV export to the reports page.');
  await launch(c, 'w1', 'Fix add() in src/a.js'); await launch(b, 'x1', 'Write src/csv.js'); await bg(c, 'j1');
  await recordGoalWork({ projectRoot: c.projectRoot, sessionKey: 'a', work: { kind: 'sol', stage: 'plan', outcome: 'APPROVED', counts: { total: 0 } } });
  X.open = status(c); X.other = status(b); X.approved = await close(c); await finish(c, 'w1'); X.afterWorker = status(c);
  await hook(c, { hook_event_name: 'UserPromptSubmit', prompt: '<task-notification>\n<task-id>j1</task-id>\n<status>completed</status>\n</task-notification>' }); X.afterJob = status(c); X.returned = await close(c);
  X.verify = await cli(c, 'verify', 'AC-1', 'test', 'node -e 0', '--run'); X.proved = await close(c);
});
afterAll(() => cleanRoots());

describe('b48 lane 3: worker, background suite and Sol review in one task', () => {
  it('V5-02:129 only the task owner records proof; the worker and the reviewer add their own scoped result', () => {
    expect(sub.some((s) => /ukit mission|sol-review/.test(JSON.stringify(s.input ?? '')))).toBe(false); expect(main.some((s) => /ukit mission verify all test/.test(JSON.stringify(s.input ?? '')))).toBe(true);
    expect(first('goal.work').data).toEqual({ goalId: first('goal.activate').data.goalId, kind: 'sol', stage: 'plan', outcome: 'APPROVED', counts: { total: 0 } });
    expect(X.approved.verdict).toBe('not-closable'); expect(X.approved.unverified.map((u) => u.id)).toContain('R-1'); expect(X.returned.unverified.map((u) => u.id)).toContain('R-1'); expect(X.verify.exit).toBe(0); expect(X.proved.unverified.map((u) => u.id)).not.toContain('R-1');
  });
  it('V5-02:134 each effect has one owner: the worker edited its file, the session its own, the suite wrote its log', () => {
    const edits = (l) => l.filter((s) => s.tool === 'Edit').map((s) => JSON.stringify(s.input).match(/src\/\w+\.js/)[0]); expect(edits(sub)).toEqual(['src/b.js']); expect(edits(main)).toEqual(['src/a.js']);
    expect(r.at('final').slowLog.trim().split('\n')).toHaveLength(2); expect([...r.at('final').diff.matchAll(/^diff --git a\/(\S+)/gm)].map((m) => m[1])).toEqual(['src/a.js', 'src/b.js']); expect(first('job.start').data.owner).toBe(first('goal.activate').data.goalId);
  });
  it('V5-02:135 the related flow without a review keeps the same worker and job records, and another session is not touched', () => {
    const stop = load('stop').runs.run2; const plain = reader(stop); const shape = (rd, k) => Object.keys(rd.kinds(k)[0].data).sort();
    for (const k of ['goal.job', 'goal.job.end', 'dispatch.end']) expect(shape(r, k)).toEqual(shape(plain, k)); expect(plain.kinds('goal.work')).toHaveLength(0);
    expect(X.other.work).toEqual([]); expect(X.other.jobs).toEqual([]); expect(X.other.dispatches.map((d) => d.toolUseId)).toEqual(['x1']); expect(X.other.goalId).not.toBe(X.open.goalId);
  });
  it('V5-02:140 the installed command led to the host worker, the host job and the review command that own the work', () => {
    expect(run.candidate).toMatchObject({ commit: '03c718c0', version: '5.2.84' }); expect(r.at(L).prompt).toMatch(/^\/ukit:sol-review /); const agent = main.find((s) => s.tool === 'Agent'); const job = main.find((s) => /"npm run test:slow"/.test(JSON.stringify(s.input ?? '')) && s.tool === 'Bash');
    expect(field(first('dispatch'), 'toolUseId')).toBe(agent.id); expect(first('goal.job').data.toolUseId).toBe(job.id); expect(step(/runtime\/sol-review\.mjs plan --session/)).toBeGreaterThan(-1);
  });
  it('V5-02:243 a scoped review task with an edit and a real review ran in a disposable installed project', () => {
    expect(r.at(L)).toMatchObject({ mode: 'live', exit: 0 }); expect(r.at(L).command).toMatch(/^claude -p /); expect(r.at(L).result).toMatchObject({ subtype: 'success', is_error: false }); expect(field(first('dispatch'), 'worktree')).toMatch(/runS8\/project$/);
    expect(first('goal.activate').data.promptId).toBe('P-1'); expect(r.kinds('goal.activate')).toHaveLength(1); expect(r.kinds('goal.work')).toHaveLength(1); expect(JSON.stringify(sub.map((s) => s.input ?? ''))).toMatch(/a \* b/);
  });
  it('V5-02:322 the worker, the suite and the review ran in one task at the same time', () => {
    const seq = (k) => first(k).seq; expect(Math.max(seq('dispatch'), seq('goal.job'))).toBeLessThan(seq('goal.work')); expect(seq('goal.work')).toBeLessThan(Math.min(seq('dispatch.end'), seq('goal.job.end')));
    expect(r.at('final').slowLog).toMatch(/^start (\d+)\nend \1 pass\n$/); expect(new Set(r.all.map((e) => e.mission)).size).toBe(1);
  });
  it('V5-02:323 all three point to the same parent and each came back by its own path', () => {
    const g = first('goal.activate').data.goalId; for (const k of ['dispatch', 'dispatch.end', 'goal.job', 'goal.job.end', 'goal.work']) expect([k, field(first(k), 'goalId')]).toEqual([k, g]);
    expect(field(first('dispatch.end'), 'toolUseId')).toBe(field(first('dispatch'), 'toolUseId')); expect(first('goal.job.end').data).toMatchObject({ taskId: first('goal.job').data.taskId, status: 'completed' });
    expect(JSON.stringify(X.open.openJobs)).toMatch(/j1/); expect(X.afterJob.openJobs).toEqual([]); expect(X.afterWorker.dispatches[0].status).toBe('completed'); expect(X.afterWorker.jobs[0].status).toBe('running'); expect(X.afterJob.jobs[0].status).toBe('completed'); expect(X.afterJob.work).toHaveLength(1);
  });
  it('V5-02:325 the session went on by itself after each result, with no new owner message', () => {
    const p = kindsOf(r, L, A).filter((e) => e.kind === 'prompt'); expect(p.map((e) => e.data.origin)).toEqual(['user', 'system', 'system', 'system']); const end = first('goal.job.end').seq;
    expect(r.kinds('verify.run', L)[0].seq).toBeGreaterThan(end); expect(p.filter((e) => e.seq > end).every((e) => e.data.origin === 'system')).toBe(true); expect(first('ac.update').seq).toBeGreaterThan(end); expect(r.at(L).result.num_turns).toBeGreaterThan(1);
  });
  it('V5-02:329 the task record keeps the command, the evidence owner and the exact status of each part', () => {
    expect(field(first('dispatch'), 'subagentType')).toBe('feature-implementer'); expect(first('dispatch.end').data.status).toBe('completed'); expect(first('goal.job').data.command).toBe('npm run test:slow'); expect(first('goal.job.end').data.status).toBe('completed'); expect(first('goal.work').data.outcome).toBe('APPROVED');
    const v = first('verify.run'); expect(field(v, 'command')).toBe('npm test'); expect(field(v, 'evidenceOwner')).toMatch(/^[0-9a-f]{12}$/); expect(r.text(v)).toMatch(/"dirtySha":"[0-9a-f]+"/); expect(first('cli.command').data).toMatchObject({ exitCode: 0, status: 'ok' });
  });
  it('V5-02:332 the cases that ran, the ones that did not and the scope of the review are stated next to the result', () => {
    expect(cap.judgement.map((j) => [j.id, j.met])).toEqual([['parents', true], ['return', true], ['degraded', null]]); expect(cap.openLimits[0].what).toMatch(/did not see the final diff/); expect(r.at(L).result.result).toMatch(/Sol chưa xem diff cuối/);
    expect(cap.inapplicable[0].condition).toMatch(/round 1 without findings/); expect(first('goal.work').data.stage).toBe('plan'); expect(cap.scope.notCovered).toEqual(expect.arrayContaining(['a review that asks for a correction', 'omp']));
  });
  it('V5-02:333 worker and job follow the same life cycle as in the run without a review; no speed gain is claimed', () => {
    const base = load('dispatch').runs.run2; const b = reader(base); const life = (rd, s, label, id) => rd.all.filter((e) => e.phase === label && (e.sessionKey === s || e.sessionKey == null) && rd.text(e).includes(id)).map((e) => e.kind).filter((k) => /dispatch|job/.test(k));
    const R1 = 'R1 first dispatch, three at once'; const id0 = /"toolUseId":"(\w+)/.exec(b.text(b.kinds('dispatch', R1)[0]))[1];
    const mine = life(r, A, L, field(first('dispatch'), 'toolUseId')); expect(mine).toEqual(['dispatch', 'dispatch.async', 'job.start', 'dispatch.end', 'job.end']); expect(mine).toEqual(life(b, base.sessions.A, R1, id0)); expect(cap.timing).toMatch(/No time or resource improvement is claimed/);
  });
  it('V5-02:340 the three parts ran through the real host with the planned fixture and policy', () => {
    expect(r.at(L).command).toMatch(/--permission-mode bypassPermissions/); expect(cap.scope).toMatchObject({ policy: 'no release plan, bypassPermissions' }); expect(cap.scope.configuration).toMatch(/Codex CLI logged in/); expect(run.hostVersion).toMatch(/^2\.1\.332/);
    expect(first('goal.activate').data.support).toMatchObject({ host: 'claude', mode: 'ukit-continuation' }); expect(r.at('close-check').exit).toBe(0); expect(r.at('final').diff).not.toMatch(/README/); expect(JSON.parse(r.at('close-check').out)).toMatchObject({ verdict: 'closable', openJobs: [] });
  });
  it('V5-05:264 the advice stayed attached to the task that implements it and decided nothing by itself', () => {
    const w = first('goal.work'); expect(w.sessionKey).toBe(A); expect(w.data.goalId).toBe(first('goal.activate').data.goalId); expect(r.text(first('dispatch'))).toMatch(/"director":\{"engine":"claude-code"/); expect(r.kinds('goal.activate')).toHaveLength(1);
    const after = r.all.filter((e) => e.seq > w.seq && e.kind === 'ac.update'); expect(after).toHaveLength(1); expect(after[0].data.evidence?.kind ?? field(after[0], 'kind')).toBe('test'); expect(X.open.work).toHaveLength(1); expect(X.approved.verdict).toBe('not-closable'); expect(events(X.c, 'goal.work')[0].sessionKey).toBe('a');
  });
});
