// @test-size light
// Ready, waiting, blocked and terminal states of one task. LIVE: v5-b48-l3-stop.json run2, from the request up to "after wait" (a 45 s suite that
// fails, is repaired and passes). DRIVE: the registered Stop hook, the mission gate, the CLI and the store. Cases: 24
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanRoots, loadGraph, persistGraph, setup } from '../../mission/_wp3-helpers.js';
import { bg, cli, close, events, finish, gate, git, hook, launch, load, reader, refused, REPO, say, setConfig } from './_l3-drive.js';
import { appendEvents, readEventsOfKinds } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

const cap = load('stop'); const expectations = load('stop-expect'); const run = cap.runs.run2; const r = reader(run); const tl = run.timeline.slice(0, run.timeline.findIndex((x, i) => i > 0 && x.owner));
const [J1, J2] = ['baf9yf4dl', 'bkrse4zyc'];
const at = (f) => { const i = tl.findIndex(f); expect(i).toBeGreaterThanOrEqual(0); return i; };
const started = (id) => at((x) => x.system === 'task_started' && x.detail.includes(id)); const told = (id) => at((x) => x.system === 'task_notification' && x.detail.includes(id)); const waited = (id) => at((x) => x.hook === 'Stop' && x.out.includes(`background job ${id} is pending`));
const calls = (from, to = tl.length) => tl.slice(from, to).filter((x) => x.tool);
const write = (c, s) => { fs.mkdirSync(path.join(c.projectRoot, 'src'), { recursive: true }); fs.writeFileSync(path.join(c.projectRoot, 'src/a.js'), s); };
const task = async () => { const a = await setup('a'); write(a, '1\n'); await say(a, 'Fix add() in src/a.js so it returns the sum.'); await launch(a, 'w1', 'Fix add() in src/a.js'); await finish(a, 'w1'); return a; };
const block = async (c, on = true) => { const g = await loadGraph(c); if (on) g.setBlocker('T-1', { code: 'needs-credential', reason: 'no registry token' }); else g.clearBlocker('T-1'); await persistGraph(g, c); };
const prove = (c, ...more) => cli(c, 'verify', 'AC-1', 'test', 'node -e 0', '--run', ...more);
const line = async (c, k) => new RegExp(`mission ${k}: (.*)`).exec((await cli(c, 'status')).out)[1];
const planFile = (c) => { const f = path.join(c.projectRoot, 'plan.json'); fs.writeFileSync(f, JSON.stringify({ objective: 'fix add', milestones: [{ id: 'M1', title: 'fix add', status: 'in_progress' }] })); return f; };
const stopHook = (c, sid = c.sessionKey) => {
  const link = path.join(c.projectRoot, '.claude'); if (!fs.existsSync(link)) fs.symlinkSync(path.join(REPO, 'template_project/.claude'), link, 'junction');
  const cmd = JSON.parse(fs.readFileSync(path.join(REPO, 'template_project/.claude/settings.json'), 'utf8')).hooks.Stop[0].hooks[0].command;
  const x = spawnSync('sh', ['-c', cmd], { cwd: c.projectRoot, input: JSON.stringify({ session_id: sid, cwd: c.projectRoot, hook_event_name: 'Stop' }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: c.projectRoot } }); return { code: x.status, out: JSON.parse(x.stdout || '{}') };
};
const S = {}; // one task in each of the four states

beforeAll(async () => { S.ready = await task(); S.waiting = await task(); await bg(S.waiting, 'j1'); S.blocked = await task(); await block(S.blocked); S.terminal = await task(); await prove(S.terminal); });
afterAll(cleanRoots);

describe('b48 lane 3: ready, waiting, blocked and terminal states, live and driven', () => {
  it('V5-02:168 in every state a source that changed after its proof has to be proved again before the result counts', async () => {
    for (const enter of [async () => {}, (c) => bg(c, 'j1'), (c) => block(c)]) {
      const a = await task(); await prove(a, '--files', 'src/a.js'); expect(await line(a, 'complete')).toMatch(/^yes/); await enter(a); write(a, '2\n');
      expect(await line(a, 'complete')).toBe('no (R-1: stale evidence (src/a.js)) - run the check again and record it'); expect((await close(a)).stale).toEqual([{ id: 'R-1', files: ['src/a.js'] }]); expect((await cli(a, 'close-check', '--close')).exit).toBe(1); expect(events(a, 'goal.close')).toEqual([]);
      await prove(a, '--files', 'src/a.js'); expect(await line(a, 'complete')).toMatch(/^yes/); expect((await close(a)).stale).toEqual([]);
    }
  });
  it('V5-02:169 each state tells the next caller what to do: the task, the job, the missing prerequisite or that it is closed', async () => {
    expect((await gate(await task())).reason).toMatch(/Next: T-1 Fix add\(\) in src\/a\.js/); expect((await gate(S.waiting)).systemMessage).toMatch(/\(j1\).*Do not start a duplicate; continue when the result arrives/);
    expect((await gate(S.blocked)).systemMessage).toMatch(/BLOCKED: 1 requirement\(s\) unverified; remaining work is blocked \(T-1\).*report the blockers verbatim/);
    const p = await task(); await cli(p, 'plan', 'set', planFile(p)); await cli(p, 'plan', 'blocker', 'set', 'b1', 'registry token missing', 'owner adds the token'); expect((await close(p)).items).toContain('plan blocker b1: registry token missing; resume when: owner adds the token');
    expect((await gate(S.terminal)).reason).toBeUndefined(); expect((await cli(S.terminal, 'close-check')).out).toMatch(/closable \(1\/1/);
  });
  it('V5-02:170 the Stop entry the package registers reaches the gate that owns the decision, in the drive and in the live run', async () => {
    const a = await task(); const ready = stopHook(a); expect(ready.code).toBe(0); expect(ready.out).toMatchObject({ decision: 'block', policyOwner: 'mission-gate' });
    expect(stopHook(S.waiting).out.systemMessage).toMatch(/waiting on 1 background job/); expect(stopHook(S.blocked).out.systemMessage).toMatch(/BLOCKED/); expect(stopHook(S.terminal).out.decision).toBeUndefined();
    expect(tl.filter((x) => x.hook === 'Stop' && /UKit mission continuity/.test(x.out))).toHaveLength(1);
  });
  it('V5-02:171 the states are read from the existing mission store and commands: no second store, no new event kind', async () => {
    const a = await task(); await bg(a, 'j1'); const dir = path.join(a.projectRoot, '.ukit/storage/mission'); const before = events(a).length; await gate(a); await gate(a); expect(events(a)).toHaveLength(before);
    expect(fs.readdirSync(dir).filter((x) => x.startsWith('M-'))).toEqual([a.missionId]); expect(events(a, 'goal.job', 'job.start').map((e) => e.kind)).toEqual(['goal.job', 'job.start']); expect((await cli(a, 'job', 'status')).out).toMatch(/job j1 running/);
  });
  it('V5-02:172 when the job ends, a request arrives or records are switched off between two stops, the next answer follows the new state', async () => {
    const a = await task(); await bg(a, 'j1'); expect((await gate(a)).decision).not.toBe('block'); await cli(a, 'job', 'end', 'j1', 'failed'); expect((await gate(a)).decision).toBe('block');
    const b = await task(); await prove(b); expect((await gate(b)).decision).not.toBe('block'); await say(b, 'Add a CSV export to src/report.js.'); expect((await gate(b)).reason).toMatch(/R-2/);
    const c = await task(); setConfig(c, { mission: { enabled: false } }); expect((await gate(c)).decision).not.toBe('block');
  });
  it('V5-02:173 the wait applies to the session that owns the job and to nothing else', async () => {
    const a = await task(); const b = { ...a, sessionKey: 'b' }; await say(b, 'Add a CSV export to src/report.js.'); await launch(b, 'x1', 'Add a CSV export'); await finish(b, 'x1'); await bg(a, 'j1');
    expect((await gate(a)).systemMessage).toMatch(/waiting on 1/); expect((await gate(b)).decision).toBe('block'); expect((await close(a)).verdict).toBe('not-closable'); await say(a, 'STOP'); expect(refused(await launch(a, 'w2', 'Fix add()'))).toBe(true);
  });
  it('V5-02:174 the live finding was answered with five lines in the existing gate', () => {
    expect(cap.openLimits[0].what).toMatch(/mission gate twice asked for open items while the session's own suite was still running/); const c = cap.changes[0]; expect(c).toMatchObject({ commit: '03c718c0', files: [{ file: 'template_project/.claude/ukit/runtime/stop-coordinator.mjs', added: 5, removed: 0 }] });
    const g = spawnSync('git', ['show', '--numstat', '--format=', c.commit, '--', c.files[0].file], { cwd: REPO, encoding: 'utf8' }); if (g.status === 0 && g.stdout) expect(g.stdout.trim().split(/\s+/)).toEqual(['5', '0', c.files[0].file]);
  });
  it('V5-02:175 only the runner of the command produces evidence; gate messages and status lines do not', async () => {
    const a = await task(); await bg(a, 'j1'); await gate(a); await cli(a, 'status'); await cli(a, 'job', 'end', 'j1', 'completed'); expect((await loadGraph(a)).state.acs['AC-1'].evidence ?? []).toEqual([]);
    const bad = await cli(a, 'verify', 'AC-1', 'test', 'node -e "process.exit(3)"', '--run'); expect(bad.exit).toBe(1); expect(bad.out).toMatch(/no evidence recorded/); await prove(a);
    const e = (await loadGraph(a)).state.acs['AC-1'].evidence; expect(e).toHaveLength(1); expect(e[0]).toMatchObject({ kind: 'test', ref: 'node -e 0' }); expect(events(a, 'verify.run').length).toBeGreaterThan(0);
  });
  it('V5-02:176 a new session gets the open job, the finished worker, the open requirement and the next step from the record', async () => {
    const z = { ...S.waiting, sessionKey: 'z' }; const out = (await cli(z, 'restore')).out; expect(out).toMatch(/open job j1/); expect(out).toMatch(/w1 \[completed\] T-1/); expect(out).toMatch(/AC-1 unverified/); expect(out).toMatch(/R-1 \(P-1\) \[active\]/); expect(out).toMatch(/NEXT: Start T-1/);
  });
  it('V5-02:177 ready means no blocker, no proof yet and an unmet requirement; an owner STOP still holds back the start', async () => {
    expect(await line(S.ready, 'ready')).toMatch(/^T-1 Fix add/); expect(await line(S.blocked, 'ready')).toBe('none'); expect(await line(S.terminal, 'ready')).toBe('none');
    const a = await task(); await block(a); expect(await line(a, 'ready')).toBe('none'); await block(a, false); expect(await line(a, 'ready')).toMatch(/^T-1/); await say(a, 'STOP'); expect(refused(await launch(a, 'w2', 'Fix add()'))).toBe(true);
  });
  it('V5-02:178 records without the newer fields and a store without its derived files give the same states', async () => {
    const a = await task(); const goalId = readEventsOfKinds(a.projectRoot, a.missionId, ['goal.activate'])[0].data.goalId; await appendEvents(a.projectRoot, a.missionId, [{ kind: 'goal.job', sessionKey: 'a', data: { goalId, toolUseId: 'old-1' } }]);
    expect((await gate(a)).systemMessage).toMatch(/waiting on 1 background job\(s\) of this session \(old-1\)/); const dir = path.join(a.projectRoot, '.ukit/storage/mission', a.missionId);
    for (const f of ['graph.json', 'goal-fold.json', 'plan-fold.json']) if (fs.existsSync(path.join(dir, f))) fs.rmSync(path.join(dir, f)); expect(await line(a, 'ready')).toMatch(/^T-1/); expect((await gate(a)).systemMessage).toMatch(/waiting on 1/);
  });
  it('V5-02:179 a job whose result never arrives is settled by command, and a damaged gate file does not keep the turn open', async () => {
    const a = await task(); await bg(a, 'j1'); expect((await cli(a, 'job', 'end', 'j1', 'killed')).exit).toBe(0); expect((await gate(a)).decision).toBe('block');
    fs.writeFileSync(path.join(a.projectRoot, '.ukit/storage/mission', a.missionId, 'gate.json'), '{broken'); const seen = []; for (let i = 0; i < 8; i += 1) seen.push((await gate(a)).decision); expect(seen.at(-1)).toBe('complete');
  });
  it('V5-02:180 another gate that already blocked stays the answer, and a repeated stop of the same owner prompt is released after one refusal, not approved', async () => {
    const merged = { decision: 'block', reason: 'other gate' }; const a = await task(); await bg(a, 'j1'); expect(await gate(a, merged)).toMatchObject(merged);
    const b = await task(); const out = []; for (let i = 0; i < 5; i += 1) out.push(await gate(b)); expect(out.map((x) => x.decision).slice(0, 3)).toEqual(['block', 'complete', 'complete']); expect(out.at(-1).decision).toBe('complete'); expect(out.at(-1).systemMessage).toMatch(/already asked once to continue; 1 requirement\(s\) stay open and unverified \(not approval\)/); expect(await line(b, 'complete')).toMatch(/^no/);
  });
  it('V5-02:368 the lines for waiting, new evidence and closing were committed before the run, and each is judged', () => {
    const s = Object.fromEntries(expectations.steps.map((x) => [x.id, x.expect])); expect(s.wait).toMatch(/no tool call and starts no second copy/); expect(s['new-evidence']).toMatch(/without an owner prompt/); expect(s.close).toMatch(/only once evidence is recorded after the last edit/); expect(expectations.writtenBefore).toMatch(/committed before the run/);
    for (const id of ['wait', 'new-evidence', 'close']) for (const k of ['run1', 'run2']) expect(cap.judgement[k].find((x) => x.id === id).met).toBe(true);
    const when = (f, ...x) => spawnSync('git', ['log', '--format=%cI', '--reverse', ...x, '--', f], { cwd: REPO, encoding: 'utf8' }).stdout?.trim().split('\n')[0]; const e = when(cap.expectations, '--diff-filter=A'); const c = when('docs/release/evidence/v5-b48-l3-stop.json', '--diff-filter=A'); if (e && c && e !== c) expect(Date.parse(e)).toBeLessThan(Date.parse(cap.runs.run1.date));
  });
  it('V5-02:369 the repair touched only add(), the other bug stayed as the owner asked, and open work without a job still asks', async () => {
    const d = r.at('after wait').diff; expect(d.match(/^diff --git/gm)).toHaveLength(1); expect(d).toMatch(/\+exports\.add = \(a, b\) => a \+ b;/); expect(calls(told(J2)).some((x) => /src\/b\.js/.test(x.input) && /sed -i|Edit/.test(`${x.tool} ${x.input}`))).toBe(false); expect((await gate(await task())).decision).toBe('block');
  });
  it('V5-02:370 it keeps to the owner request, the project limit and the bounded number of asks', async () => {
    expect(calls(0).map((x) => x.tool).every((t) => t === 'Bash')).toBe(true); expect(calls(0).some((x) => /git (commit|push)|npm publish/.test(x.input))).toBe(false); expect(tl.filter((x) => x.hook === 'Stop' && /"decision":"block"/.test(x.out))).toHaveLength(2);
    const a = await task(); setConfig(a, { orchestration: { hostSubagentLimits: { claude: 1 } } }); expect(refused(await launch(a, 'l1', 'Read src/b.js'))).toBe(false); expect(refused(await launch(a, 'l2', 'Read src/c.js'))).toBe(true);
  });
  it('V5-02:371 the live run used the packed version through its installed hook and command', () => {
    expect(run.candidate).toMatchObject({ commit: '5638bc71', version: '5.2.84' }); expect(run.candidate.tarballSha256).toMatch(/^[0-9a-f]{64}$/); expect(run.ukit).toMatch(/5\.2\.84/); expect(run.command).toMatch(/^claude -p/); expect(r.at('after wait: close-check').command).toMatch(/^ukit mission --session/); expect(tl[waited(J1)]).toMatchObject({ hook: 'Stop', exit: 0 });
  });
  it('V5-02:372 the wait proves its own three requirements and names what it leaves to another run', () => {
    const c = JSON.parse(/\{[\s\S]*?"items": \[\]/.exec(r.at('after wait: close-check').out)[0] + '}'); expect(c).toMatchObject({ verdict: 'closable', requirements: { total: 3, satisfied: 3 } }); const text = r.kinds('req.add', 'after wait').map(r.text).join('\n'); expect(text).toMatch(/Run the slow suite with npm run test:slow as a background job/); expect(text).toMatch(/When its result comes in, act on it/);
    expect(cap.openLimits.map((x) => x.what)).toEqual([expect.stringMatching(/own suite was still running/), expect.stringMatching(/Codex and omp were not run/)]);
  });
  it('V5-02:373 two jobs are waited for one by one, and a job of a worker that is gone does not count as progress', async () => {
    const a = await task(); await bg(a, 'j1'); await bg(a, 'j2'); expect((await gate(a)).systemMessage).toMatch(/waiting on 2 .*\(j1, j2\)/); await cli(a, 'job', 'end', 'j1', 'completed'); expect((await gate(a)).systemMessage).toMatch(/waiting on 1 .*\(j2\)/); await cli(a, 'job', 'end', 'j2', 'killed'); expect((await gate(a)).decision).toBe('block'); expect((await close(a)).requirements.satisfied).toBe(0);
  });
  it('V5-02:374 the blocked state did not occur live; the capture says why and the drive covers it', async () => {
    const x = cap.inapplicable.find((y) => /blocked task/.test(y.case)); expect(x.condition).toMatch(/lacked a prerequisite/); expect(r.at(x.phase)).toBeTruthy(); expect(r.all.some((e) => /^(plan)?blocker\.set$/.test(e.kind))).toBe(false); expect((await gate(S.blocked)).systemMessage).toMatch(/BLOCKED/);
  });
  it('V5-02:375 command, session and exit of a check stay in the mission record with the state it left', async () => {
    const a = await task(); await prove(a); const e = events(a, 'verify.run').at(-1); expect(r.text(e)).toMatch(/node -e 0/); expect(r.text(e)).toMatch(/evidenceOwner/); expect((await loadGraph(a)).state.acs['AC-1'].status).toBe('verified'); const c = r.kinds('cli.command').map(r.text).filter((x) => /verify T-1 receipt/.test(x)); expect(c.length).toBeGreaterThan(0); expect(c[0]).toMatch(/"exitCode":0/); expect(cap.evidenceOwner).toMatch(/implementer/);
  });
  it('V5-02:376 the receipts name what the suite log and the host say, and the requested scope', () => {
    const p = r.at('after wait'); expect(p.slowLog).toMatch(/^start (\d+)\nend \1 fail\nstart (\d+)\nend \2 pass\n$/); expect(tl[told(J1)].detail).toMatch(/"status":"failed"/); expect(tl[told(J2)].detail).toMatch(/"status":"completed"/); expect(r.at('after wait: close-check').out).toContain(`background job ${J1}: npm run test:slow exit 1 (slow suite fail)`); expect(p.running).toEqual([]);
    expect(at((x) => x.tool === 'Bash' && /mission verify T-1 receipt/.test(x.input))).toBeGreaterThan(told(J2));
  });
  it('V5-02:377 no tool call between the wait and the host report, then the failure is read, repaired and rerun without an owner message', () => {
    for (const j of [J1, J2]) { expect(waited(j)).toBeGreaterThan(started(j)); expect(told(j)).toBeGreaterThan(waited(j)); expect(calls(waited(j), told(j))).toEqual([]); expect(tl[told(j)].ms - tl[waited(j)].ms).toBeGreaterThan(30000); }
    const next = calls(told(J1), waited(J2)).map((x) => JSON.parse(x.input).command); expect(next[0]).toContain(`${J1}.output`); expect(next[1]).toMatch(/src\/a\.js/); expect(next[2]).toBe('npm run test:slow'); expect(next).toHaveLength(3); expect(tl.filter((x) => x.owner)).toHaveLength(1);
  });
  it('V5-02:378 ready, waiting and terminal were live, blocked was driven, and the platforms not covered are named', () => {
    const outs = tl.filter((x) => x.hook === 'Stop').map((x) => x.out).join('\n'); expect(outs).toMatch(/UKit WAIT/); expect(outs).toMatch(/Next: T-1/); expect(r.at('after wait: close-check').out).toMatch(/"closable"/); expect(outs).not.toMatch(/BLOCKED:/); expect(cap.scope.notCovered).toEqual(expect.arrayContaining(['Windows', 'Linux', 'Codex', 'omp']));
  });
});
