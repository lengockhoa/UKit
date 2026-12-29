// @test-size light
// First dispatch under races, retries, revision and reinstall: one Goal per task and one record per worker.
// LIVE: v5-b48-l3-dispatch.json run2 (real `claude -p` sessions; steps marked replay deliver a recorded hook payload again). DRIVE: the shipped hook, command and store. Cases: 30
import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { cli, close, events, finish, hostHook, launch, load, reader, refused, registered, respelled, say, setConfig, status } from './_l3-drive.js';

const cap = load('dispatch'); const run = cap.runs.run2; const two = reader(run); const one = reader(cap.runs.run1);
const { A, C, D, N, Q } = run.sessions;
const R1 = 'R1 first dispatch, three at once'; const R2 = 'R2 resume with the revised master'; const R3 = 'R3 lower host limit'; const R5 = 'R5 native goal';
const REPLAY = 'same call delivered again six times at once'; const RACE = 'six first dispatches of one new session at once';
const field = (e, k) => new RegExp(`"${k}":\\s*"?([^",}\\]]+)`).exec(two.text(e))?.[1];
const of = (kind, s, label) => two.kinds(kind, label).filter((e) => e.sessionKey === s);
const ids = (list) => list.map((e) => field(e, 'toolUseId'));
const json = (label) => { const o = two.at(label).out; try { return JSON.parse(o); } catch { /* long output is stored cut: read the complete leading fields */ } const list = (k) => (new RegExp(`"${k}": \\[\\]`).test(o) ? [] : null); const n = /"total":\s*(\d+),\s*"satisfied":\s*(\d+)/.exec(o); return { verdict: /"verdict": "([\w-]+)"/.exec(o)[1], requirements: { total: +n[1], satisfied: +n[2] }, unverified: list('unverified'), openJobs: list('openJobs'), stale: list('stale') }; };
const agents = (label) => two.steps(label, 'main').filter((s) => s.tool === 'Agent');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const master = (label) => two.steps(label, 'main').find((s) => s.tool === 'Read' && /MASTER\.md/.test(JSON.stringify(s.input))).result.split('\n').map((l) => l.replace(/^\d+\t/, '')).join('\n');
// One activation that precedes every dispatch, every dispatch under it, every worker once.
const whole = (list) => { const act = list.filter((e) => e.kind === 'goal.activate'); const d = list.filter((e) => e.kind === 'dispatch'); const g = (e) => /"goalId":\s*"(G-\w+)/.exec(typeof e.data === 'string' ? e.data : JSON.stringify(e.data))?.[1]; const t = d.map((e) => /"toolUseId":\s*"([^"]+)/.exec(typeof e.data === 'string' ? e.data : JSON.stringify(e.data))[1]); return act.length === 1 && d.length > 0 && list.indexOf(act[0]) < list.indexOf(d[0]) && d.every((e) => g(e) === g(act[0])) && new Set(t).size === t.length; };
const inOrder = (s, ...labels) => two.all.filter((e) => e.sessionKey === s && ['goal.activate', 'dispatch'].includes(e.kind) && (!labels.length || labels.includes(e.phase)));
const X = {};

beforeAll(async () => {
  const c = await setup('a'); X.c = c; await say(c, 'Fix add() in src/a.js so it returns the sum.'); X.planOnly = status(c);
  const pay = (id) => ({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: id, subagent_type: 'general-purpose', prompt: 'List the exports of src/a.js' } });
  await Promise.all(['w1', 'w2', 'w3'].map((id) => launch(c, id, `List the exports of src/${id}.js`))); X.afterFirst = events(c);
  X.again = [hostHook(c, pay('w1')), hostHook(c, pay('w1'))]; await Promise.all([launch(c, 'w1', 'List the exports of src/w1.js'), launch(c, 'w1', 'List the exports of src/w1.js')]); X.afterAgain = events(c);
  setConfig(c, { orchestration: { hostSubagentLimits: { claude: 2 } } }); X.fullAgain = await launch(c, 'w2', 'List the exports of src/w2.js'); X.fullNew = await launch(c, 'w9', 'List the exports of src/w9.js'); X.w2 = status(c).dispatches.find((d) => d.toolUseId === 'w2'); setConfig(c, {});
  X.open = status(c); X.restore = await cli(c, 'restore'); await finish(c, 'w1'); X.ended = status(c);
  setConfig(c, { orchestration: { modelTiers: { code: 'x' } } }); X.bad = await cli(c, 'dispatch', 'start', 'k1', 'List more'); X.duringBad = status(c); setConfig(c, {});
  await say(c, 'STOP'); X.stopped = await launch(c, 'w4', 'List the exports of src/z.js'); X.stopStatus = status(c);
  await say(c, 'Resume the task and finish it.'); X.resumed = await launch(c, 'w5', 'List the exports of src/z.js'); X.final = status(c); X.close = await close(c);
});
afterAll(() => cleanRoots());

describe('b48 lane 3: a real first dispatch activates one Goal', () => {
  it('V5-02:241 a real first dispatch activated one Goal owned by the task, at the support level that is claimed', () => {
    const act = of('goal.activate', A); expect(act).toHaveLength(1); expect(act[0].phase).toBe(R1); expect(act[0].data.promptId).toBe('P-2');
    expect(act[0].data.support).toMatchObject({ host: 'claude', mode: 'ukit-continuation' }); expect(act[0].data.support.limits).toContain('goal-is-a-mission-event-not-a-host-object');
    expect(of('dispatch', A, R1).map((e) => field(e, 'goalId'))).toEqual(Array(3).fill(act[0].data.goalId)); expect(ids(of('dispatch', A, R1)).sort()).toEqual(agents(R1).map((s) => s.id).sort());
  });
  it('V5-02:242 an ordinary long request ran through the normal entry of the installed host', () => {
    const p = two.at(R1); expect(p.mode).toBe('live'); expect(p.command).toMatch(/^claude -p /); expect(p.prompt).not.toMatch(/^\/|goal/i); expect(p.exit).toBe(0); expect(p.result).toMatchObject({ subtype: 'success', is_error: false });
    expect(two.kinds('req.add', R1).filter((e) => /"promptId":"P-3"/.test(two.text(e)))).toHaveLength(3); expect(two.steps(R1, 'main').filter((s) => s.tool === 'Edit')).toHaveLength(2); expect(run.candidate.tarballSha256).toMatch(/^[0-9a-f]{64}$/);
  });
  it('V5-02:248 admission and dispatch ran through the real host with the planned fixture and policy', () => {
    expect(two.at(R1).command).toMatch(/--permission-mode bypassPermissions/); expect(cap.scope.policy).toMatch(/bypassPermissions/);
    const files = [...two.at('after R1').diff.matchAll(/^diff --git a\/(\S+)/gm)].map((m) => m[1]); expect(files).toEqual(['src/a.js', 'src/b.js']);
    expect(of('dispatch', A, R1).every((e) => field(e, 'worktree').endsWith('/project') && field(e, 'host') === 'claude')).toBe(true);
    expect(respelled(two.at(REPLAY).command)).toBe(registered('PreToolUse', 'Agent'));
  });
  it('V5-02:249 mutation, failure and recovery used disposable projects only', () => {
    expect(new Set(two.kinds('dispatch').map((e) => field(e, 'worktree')).filter(Boolean)).size).toBe(1); expect(field(two.kinds('dispatch')[0], 'worktree')).toMatch(/tmp3\/runR7\/project$/);
    expect(fs.realpathSync(X.c.projectRoot).startsWith(fs.realpathSync(os.tmpdir()))).toBe(true);
    expect(X.bad.exit).toBe(1); expect(refused(X.stopped)).toBe(true); expect(refused(X.resumed)).toBe(false); expect(X.final.dispatches.find((d) => d.toolUseId === 'w5').status).toBe('running');
  });
  it('V5-02:250 what was not observed for the entry is listed with what it needs and is not counted', () => {
    const open = cap.openLimits.find((o) => /Codex and omp/.test(o.what)); expect(open.prerequisite).toBe('their own live run'); expect(cap.scope.notCovered).toEqual(expect.arrayContaining(['Windows', 'Linux', 'omp', 'interactive Claude Code']));
    expect(new Set(two.kinds('dispatch').map((e) => field(e, 'host')))).toEqual(new Set(['claude'])); expect(cap.judgement.run2.some((j) => /omp|codex/i.test(j.id))).toBe(false);
    expect(X.open.support.nativeState).toMatchObject({ status: 'unknown' }); expect(X.open.support.fallbackReason).toBe('native-state-unknown');
  });
  it('V5-02:251 a changed master or a broken setting leaves the valid state usable', () => {
    const c = json('A close-check after revision'); expect(c.requirements).toEqual({ total: 6, satisfied: 5 }); expect(c.unverified.map((u) => u.id)).toEqual(['R-9']);
    expect(X.bad.out).toMatch(/orchestration\.modelTiers\.code/); expect(X.duringBad.goalId).toBe(X.open.goalId); expect(X.duringBad.dispatches.filter((d) => ['w2', 'w3'].includes(d.toolUseId)).map((d) => d.status)).toEqual(['running', 'running']);
  });
  it('V5-02:252 after a reinstall and a resumed session the entry admits work under the same Goal', () => {
    expect(two.at('reinstall over the running mission').exit).toBe(0); expect(two.at(R2).command).toContain(`--resume ${A}`);
    expect(of('goal.activate', A, R2)).toHaveLength(0); const g = of('goal.activate', A)[0].data.goalId; const d = of('dispatch', A, R2); expect(d.length).toBeGreaterThan(0); expect(d.every((e) => field(e, 'goalId') === g)).toBe(true);
  });
  it('V5-02:253 the record names the candidate, the environment, the input and the final result', () => {
    expect(run.candidate).toMatchObject({ commit: '03c718c0', version: '5.2.84' }); expect(run.platform).toMatch(/darwin/); expect(run.node).toMatch(/^v?\d+/); expect(run.hostVersion).toMatch(/^2\.1\.332/);
    expect(two.at(R1).prompt.length).toBeGreaterThan(50); expect(two.at(R1).result.subtype).toBe('success'); expect(json('A close-check R1').verdict).toBe('closable');
  });
  it('V5-02:254 the Goal and its worker were bound to the master text that was really accepted', () => {
    const [m1, m2] = [master(R1), master(R2)]; expect(m2.startsWith(m1.trimEnd())).toBe(true); expect(m2).toMatch(/sub\(\)/);
    expect(of('prompt', A, R1).filter((e) => e.data.origin === 'user').map((e) => e.data.textSha256)).toContain(sha(m1)); expect(of('prompt', A, R2).map((e) => e.data.textSha256)).toContain(sha(m2)); expect(sha(m1)).not.toBe(sha(m2));
    const w = of('dispatch', A, R2).find((e) => field(e, 'subagentType') === 'feature-implementer'); expect(two.text(w)).toMatch(/"anchors":\["R-9 \(P-7/); expect(two.text(w)).toMatch(/"files":\["src\/a\.js"/);
  });
  it('V5-02:255 what depends on the changed files was proved again before the result was accepted', () => {
    const work = two.all.find((e) => e.kind === 'dispatch.end' && field(e, 'toolUseId') === agents(R2).find((s) => /feature-implementer/.test(JSON.stringify(s.input))).id); const end = two.kinds('goal.close').find((e) => e.sessionKey === A);
    const again = two.kinds('verify.run', R2).filter((e) => e.seq > work.seq && e.seq < end.seq).map((e) => field(e, 'target')); expect(again).toEqual(expect.arrayContaining(['AC-1', 'AC-2', 'AC-3', 'AC-5', 'AC-6'])); expect(json('A close-check R2').requirements).toEqual({ total: 8, satisfied: 8 });
  });
  it('V5-02:256 the condition used fails when the activation is missing, doubled, late or belongs to another Goal', () => {
    const l = inOrder(A, R1); expect(whole(l)).toBe(true); expect(whole(X.afterFirst.filter((e) => /goal\.activate|^dispatch$/.test(e.kind)))).toBe(true);
    expect(whole(l.slice(1))).toBe(false); expect(whole([l[0], ...l])).toBe(false); expect(whole([l[1], l[0], ...l.slice(2)])).toBe(false); expect(whole([...l.slice(0, 3), inOrder(C)[1]])).toBe(false); expect(whole([l[0]])).toBe(false);
  });
  it('V5-02:258 a captured prompt, a playbook or a plan does not count as a first dispatch', () => {
    expect(X.planOnly?.goalId ?? null).toBeNull(); expect(of('playbook.injected', Q)).toHaveLength(1); expect(of('prompt', Q)).toHaveLength(1); expect(of('goal.activate', Q)).toHaveLength(0);
    expect(two.at('A before any dispatch').exit).toBe(1); expect(agents(R1).every((s) => of('dispatch', A, R1).some((e) => field(e, 'toolUseId') === s.id))).toBe(true);
  });
  it('V5-02:259 live observation and replayed deliveries are marked apart', () => {
    expect(two.at(R1).mode).toBe('live'); for (const l of [REPLAY, RACE]) { expect(two.at(l).mode).toBe('replay'); expect(two.at(l).steps).toBeUndefined(); }
    expect(cap.modes.live).toMatch(/real claude -p/); expect(cap.modes.replay).toMatch(/recorded hook payload.*delivered again/); expect(ids(of('dispatch', C)).every((i) => i.startsWith('toolu_race'))).toBe(true); expect(ids(of('dispatch', A)).some((i) => i.startsWith('toolu_race'))).toBe(false);
  });
});

describe('b48 lane 3: races, repeats and recovery keep one Goal and one record per worker', () => {
  it('V5-02:261 parallel, repeated and first-time racing calls each left one Goal and one record per worker, and it lasted', () => {
    expect(whole(inOrder(A, R1))).toBe(true); expect(two.at(REPLAY).results).toHaveLength(6); expect(two.at('after replay').events.filter((e) => /goal|dispatch/.test(e.kind))).toHaveLength(0);
    expect(whole(inOrder(C))).toBe(true); expect(of('dispatch', C)).toHaveLength(6); expect(of('goal.activate', A)).toHaveLength(1); expect(two.at('A after reinstall').exit).toBe(0);
  });
  it('V5-02:268 the one-Goal state was looked at again after the master changed and before the Goal closed', () => {
    const upTo = two.kinds('goal.close').find((e) => e.sessionKey === A).seq; const l = inOrder(A).filter((e) => e.seq < upTo); const n = l.filter((e) => e.phase === R2).length; expect(n).toBe(4); expect(whole(l)).toBe(true);
    expect(two.idx('A master revision 2')).toBeLessThan(two.idx('A close-check after revision')); expect(two.idx('A close-check after revision')).toBeLessThan(two.idx('A close')); expect(two.at('A close-check after revision').exit).toBe(1);
  });
  it('V5-02:269 a started worker stays open until its real end is seen', () => {
    expect(X.open.dispatches.map((d) => d.status)).toEqual(['running', 'running', 'running', 'killed']); expect(X.restore.out).toMatch(/\[running\][\s\S]*do not relaunch/);
    expect(X.ended.dispatches.find((d) => d.toolUseId === 'w1').status).toBe('completed'); expect(X.ended.dispatches.filter((d) => d.status === 'running')).toHaveLength(2);
    expect(of('dispatch.end', C, 'after race')).toHaveLength(0); for (let i = 0; i < 6; i += 1) expect(two.at(`race end ${i}`).out).toMatch(new RegExp(`toolu_race${i} completed`)); expect(of('dispatch.end', C)).toHaveLength(6);
  });
  it('V5-02:270 the owner sees the Goal, the refusal and its reason in the normal workflow', () => {
    expect(two.at('A after first dispatch').out).toMatch(/prompt P-2: Fix add\(\)[\s\S]*Met only when `ukit mission close-check` reports closable/);
    expect(two.at(R3).result.result).toMatch(/2 subagents already running for this task \(claude host lim/); expect(two.at(R3).result.subtype).toBe('success'); expect(X.bad.out).toMatch(/k1 REFUSED - Invalid route settings/);
  });
  it('V5-02:271 the slot reservation ran in the real host with the limit that was configured', () => {
    expect(cap.scope.configuration).toMatch(/hostSubagentLimits\.claude = 2 only in the step "R3 lower host limit"/); const d = of('dispatch', D, R3); expect(agents(R3)).toHaveLength(4); expect(ids(d).sort()).toEqual(agents(R3).map((s) => s.id).sort());
    const no = of('dispatch.end', D, R3).filter((e) => e.data.reason === 'over-cap'); expect(ids(no)).toEqual([ids(d)[2]]); expect(no[0].data.status).toBe('killed'); expect(of('dispatch.end', D, R3).filter((e) => e.data.status === 'completed')).toHaveLength(3);
  });
  it('V5-02:272 repeats, a broken setting and a STOP were injected in the fixture and work went on under the same Goal', () => {
    expect(X.again.map((r) => r.status)).toEqual([0, 0]); expect(X.afterAgain.filter((e) => e.kind === 'dispatch')).toHaveLength(3); expect(X.bad.exit).toBe(1);
    expect([refused(X.fullAgain), refused(X.fullNew), X.w2.status]).toEqual([false, true, 'running']); expect(X.stopStatus.stopped).toBeTruthy(); expect(X.final.stopped).toBeNull(); expect(X.final.goalId).toBe(X.open.goalId); expect(X.final.dispatches.find((d) => d.toolUseId === 'w4')).toMatchObject({ status: 'killed' });
  });
  it('V5-02:273 the hosts and cases without a real race stay listed as open', () => {
    expect(cap.scope.notCovered).toEqual(expect.arrayContaining(['omp', 'Codex as the main agent', 'a linked worktree'])); for (const o of cap.openLimits) expect([o.what.length > 20, o.prerequisite.length > 3]).toEqual([true, true]);
    expect(cap.inapplicable.find((i) => /merge/.test(i.case)).condition).toMatch(/only read files/); expect(cap.judgement.run2.find((j) => j.id === 'race').met).toBe(true); expect(two.kinds('dispatch').some((e) => field(e, 'host') !== 'claude')).toBe(false);
  });
  it('V5-02:274 a lower limit or another session changes neither the older Goals nor their finished workers', () => {
    const last = (s) => of('goal.activate', s).map((e) => e.data.goalId); expect([last(A).length, last(C).length, last(D).length]).toEqual([1, 1, 1]); expect(new Set([...last(A), ...last(C), ...last(D)]).size).toBe(3);
    const ended = ids(of('dispatch.end', A)); expect(new Set(ended).size).toBe(ended.length); expect(ids(of('dispatch', A)).sort()).toEqual([...ended].sort()); expect(of('dispatch.end', A).every((e) => e.data.status === 'completed')).toBe(true);
  });
  it('V5-02:275 a reinstall and a resume do not repeat the first dispatch', () => {
    expect(two.at('reinstall over the running mission').events ?? []).toHaveLength(0); const before = ids(of('dispatch', A, R1)); const after = ids(of('dispatch', A, R2)); expect(after.filter((i) => before.includes(i))).toEqual([]); expect(after).toHaveLength(4); expect(of('goal.activate', A)).toHaveLength(1);
  });
  it('V5-02:276 the race record holds the candidate, the host, each call and its result', () => {
    expect(run.candidate.tarballSha256).not.toBe(cap.runs.run1.candidate.tarballSha256); expect(two.at(RACE).results.map((r) => [r.id, r.code])).toEqual([0, 1, 2, 3, 4, 5].map((i) => [`toolu_race${i}`, 0]));
    const t = of('dispatch', C).map((e) => Number(field(e, 'startedAt'))); expect(Math.max(...t) - Math.min(...t)).toBeLessThan(1000); expect(two.at(REPLAY).results.map((r) => r.id)).toEqual(Array(6).fill(two.at(REPLAY).toolUseId)); expect(run.hostVersion).toMatch(/Claude Code/);
  });
  it('V5-02:277 the reservation names the task, its revision and the files of the current master', () => {
    const w = of('dispatch', A, R2)[0]; expect([field(w, 'taskId'), field(w, 'taskRevision')]).toEqual(['T-6', '1']); expect(of('prompt', A, R2)[0].data.textSha256).toBe(sha(master(R2)));
    expect(two.at('A master revision 2').out).toMatch(/1 new requirement\(s\) \(R-9\), 3 unchanged/); expect(two.text(w)).toMatch(/evidence for AC-6 Add a sub\(\) function/); expect(two.at('after R2').diff).toMatch(/\+exports\.sub = \(a, b\) => a - b;/);
  });
  it('V5-02:278 no worker was open and every requirement was proved when the Goal was accepted', () => {
    const end = two.kinds('goal.close').find((e) => e.sessionKey === A); expect(end.data.reason).toBe('closure-verified'); for (const i of ids(of('dispatch', A))) expect(of('dispatch.end', A).find((e) => field(e, 'toolUseId') === i).seq).toBeLessThan(end.seq);
    const c = json('A close-check R2'); expect(c).toMatchObject({ verdict: 'closable', openJobs: [], unverified: [], stale: [] }); expect(c.requirements).toEqual({ total: 8, satisfied: 8 });
  });
  it('V5-02:279 the condition used fails when a worker is recorded twice or the race made two Goals', () => {
    const l = inOrder(C); expect(whole(l)).toBe(true); expect(whole([...l, l.at(-1)])).toBe(false); expect(whole([l[0], { ...l[0], seq: 1 }, ...l.slice(1)])).toBe(false);
    const d = X.afterAgain.filter((e) => /goal\.activate|^dispatch$/.test(e.kind)); expect(whole(d)).toBe(true); expect(whole([...d, d.at(-1)])).toBe(false);
  });
  it('V5-02:312 after the correction the ownership proof was made again on the new candidate, not carried over', () => {
    const expectFile = load('dispatch-expect'); expect(expectFile.rerun.pointsRepeated).toEqual(expect.arrayContaining(['race', 'nested'])); expect(cap.changes.length).toBeGreaterThan(1); expect(cap.changes.flatMap((c) => c.files.map((f) => f.file)).some((f) => /runtime\/mission\//.test(f))).toBe(true);
    expect(run.candidate.commit).not.toBe(cap.runs.run1.candidate.commit); expect(Object.values(run.sessions).filter((s) => Object.values(cap.runs.run1.sessions).includes(s))).toEqual([]); expect(Date.parse(run.date)).toBeGreaterThan(Date.parse(cap.runs.run1.date));
    for (const r of [one, two]) expect(new Set(r.all.map((e) => e.mission)).size).toBe(1); expect(one.all[0].mission).not.toBe(two.all[0].mission);
    const inner = two.kinds('dispatch', 'R4 nested worker').map((e) => /"parentAgent":"(\w+)"/.exec(two.text(e))?.[1]).filter(Boolean); expect(inner).toHaveLength(1); expect(whole(inOrder(run.sessions.F))).toBe(true);
  });
});

describe('b48 lane 3: the owner sets a native /goal', () => {
  it('V5-02:281 the native state was really read, and UKit continued the work at the support level it claims', () => {
    const [first, last] = of('goal.continuation', N, R5); expect(first.data).toMatchObject({ owner: 'ukit-stop-gate', terminalOutcome: 'CONTINUE_REQUIRED', native: { status: 'active', version: '2.1.332' } }); expect(last.data).toMatchObject({ owner: 'none', native: { status: 'met' } });
    expect(two.at(R5).prompt).toMatch(/^\/goal /); expect(first.data.native.condition).toBe(two.at(R5).prompt.replace('/goal ', '')); expect(of('goal.activate', A)[0].data.support).toMatchObject({ mode: 'ukit-continuation', nativeState: { status: 'none' }, fallbackReason: 'native-goal-not-set' });
  });
  it('V5-02:291 when the native state changed the owner of the continuation was decided again before closure', () => {
    const c = of('goal.continuation', N, R5); expect(c.map((e) => [e.data.native.status, e.data.owner, e.data.terminalOutcome])).toEqual([['active', 'ukit-stop-gate', 'CONTINUE_REQUIRED'], ['met', 'none', 'COMPLETE_AND_STOP']]); expect(Date.parse(c[1].data.native.observedAt)).toBeGreaterThan(Date.parse(c[0].data.native.observedAt));
    const proof = two.kinds('verify.run', R5)[0]; expect(proof.seq).toBeGreaterThan(c[0].seq); expect(proof.seq).toBeLessThan(c[1].seq); expect(c[1].data.nativeMetIsNotClosure).toBe(true); expect(two.at('N close-check').exit).toBe(1); expect(json('N close-check').verdict).toBe('not-closable');
  });
  it('V5-02:293 the owner used /goal and the UKit diagnostic in one normal installed session', () => {
    expect(two.at(R5).exit).toBe(0); expect(two.at(R5).result.result).toMatch(/close-check` vẫn báo `not-closable`/); expect(two.at('N condition').out).toMatch(/mission goal condition \(\d+\/4000 chars[\s\S]*prompt P-14: \/goal npm test passes/); expect(two.at('N condition').out).toMatch(/a completion claim is not completion/);
  });
});
