// @test-size light
// First dispatch of a long task: baseline, entry points, eligibility and native Goal state.
// LIVE: v5-b48-l3-dispatch.json (run1 before, run2 after the correction) and v5-b48-l3-nested.json (/ukit:sol-review), real `claude -p` sessions on installed candidates.
// DRIVE: the registered hook command, the ukit mission command and the store. Cases: 29
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { REPO, cli, close, events, finish, hook, hostHook, launch, load, reader, refused, registered, respelled, say, setConfig, status } from './_l3-drive.js';

const cap = load('dispatch'); const base = cap.baseline; const one = reader(cap.runs.run1); const two = reader(cap.runs.run2); const sol = reader(load('nested').runs.run1);
const { A, F, N } = cap.runs.run2.sessions;
const R0 = 'R0 direct question'; const R1 = 'R1 first dispatch, three at once'; const R2 = 'R2 resume with the revised master'; const R3 = 'R3 lower host limit'; const R4 = 'R4 nested worker'; const R5 = 'R5 native goal';
const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const json = (r, label) => r.text({ data: r.at(label).out });
const field = (e, k) => new RegExp(`"${k}":\\s*"?([^",}]+)`).exec(two.text(e))?.[1];
const agents = (r, label) => r.steps(label, 'main').filter((s) => s.tool === 'Agent');
const D = {};

beforeAll(async () => {
  const c = await setup('a'); D.c = c; await say(c, 'Fix add() in src/a.js so it returns the sum.');
  D.beforeDispatch = status(c); D.first = hostHook(c, { hook_event_name: 'PreToolUse', tool_name: 'Task', tool_use_id: 'w1', tool_input: { description: 'w1', subagent_type: 'general-purpose', prompt: 'Fix add() in src/a.js' } });
  D.garbage = hostHook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent' }, '{not json'); D.afterFirst = events(c).map((e) => e.kind);
  await hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'in1', agent_id: 'ag1', tool_input: { description: 'in1', subagent_type: 'Explore', prompt: 'List the exports of src/b.js' } });
  D.reqAfterNested = events(c, 'req.add').length;
  setConfig(c, { orchestration: { hostSubagentLimits: { claude: 2 } } }); D.overCap = await launch(c, 'w3', 'List the exports of src/z.js'); await finish(c, 'in1'); D.afterRoom = await launch(c, 'w4', 'List the exports of src/z.js');
  D.restore = await cli(c, 'restore'); D.close = await close(c);
  setConfig(c, { orchestration: { modelTiers: { code: 'x' } } }); D.badRoute = await cli(c, 'dispatch', 'start', 'k2', 'more');
  setConfig(c, {}); D.fixedRoute = await cli(c, 'dispatch', 'start', 'k3', 'more'); await say(c, 'STOP'); D.stopped = await cli(c, 'dispatch', 'start', 'k4', 'more');
});
afterAll(cleanRoots);

describe('b48 lane 3: first dispatch, baseline and entry', () => {
  it('V5-02:021 one ordinary long request and one installed /ukit:sol-review are both traced from the prompt to their first dispatch', () => {
    for (const [r, label] of [[two, R1], [sol, 'S1 sol-review']]) {
      expect(r.at(label)).toMatchObject({ mode: 'live', exit: 0 });
      const ev = r.at(label).events; const k = (kind) => ev.findIndex((e) => e.kind === kind);
      expect(k('prompt')).toBeGreaterThanOrEqual(0); expect(k('req.add')).toBeGreaterThan(k('prompt')); expect(k('goal.activate')).toBeGreaterThan(k('req.add')); expect(k('dispatch')).toBeGreaterThan(k('goal.activate'));
      const call = agents(r, label)[0]; expect(r.text(ev[k('dispatch')])).toContain(call.id);
    }
    expect(sol.at('S1 sol-review').prompt).toMatch(/^\/ukit:sol-review /);
  });
  it('V5-02:022 the record names repository, worktree, branch, both candidates, what was uncommitted and what this lane may do', () => {
    const b = base.repository; expect(JSON.parse(read('package.json')).name).toBe(b.package);
    expect(b).toMatchObject({ branch: 'opus/l3', candidateBeforeChange: cap.runs.run1.candidate.commit, candidateAfterChange: cap.runs.run2.candidate.commit });
    expect(b.worktree).toMatch(/lanes\/l3$/); expect(b.uncommitted).toContain('.omp/README.md'); expect(b.notAuthorized).toEqual(expect.arrayContaining(['push', 'tag', 'publish']));
    expect(cap.runs.run1.candidate.tarballSha256).not.toBe(cap.runs.run2.candidate.tarballSha256);
  });
  it('V5-02:023 each instruction file of the entry path is named with the rule that was used, and the rule is in that file', () => {
    expect(base.instructions.map((x) => x.file)).toEqual(['PROJECT_IMPORTANT.md', 'CLAUDE.md', 'template_project/CLAUDE.md']);
    // the root CLAUDE.md of this repository is generated and not committed; the template it is written from is
    const words = { 'PROJECT_IMPORTANT.md': /must work on all 3 engines/, 'CLAUDE.md': /Quality first, then speed, then token discipline/, 'template_project/CLAUDE.md': /[Nn]ever stop after read-only steps/ };
    for (const x of base.instructions) { expect(read(x.file === 'CLAUDE.md' ? 'template_project/CLAUDE.md' : x.file)).toMatch(words[x.file]); expect(x.appliedTo.length).toBeGreaterThan(30); }
  });
  it('V5-02:024 the accepted master text is fixed by hash and lines, and its acceptance items are the rows of V5-02', () => {
    expect(base.master.sha256).toMatch(/^acaa1b81[0-9a-f]{56}$/); expect(base.master.lines).toMatch(/530-1029 are V5-02/);
    const rows = read(base.master.acceptance); for (const id of ['V5-02:002', 'V5-02:021', 'V5-02:241', 'V5-02:261']) expect(rows).toContain(id.split(':')[1]);
  });
  it('V5-02:025 every caller of the first dispatch reaches the one owner, and the generated copy equals the packaged source', () => {
    expect(base.callers).toHaveLength(4);
    for (const c of base.callers) { expect(read(c.entry), c.entry).toContain(c.call); expect(c.owner).toBe('template_project/.claude/ukit/runtime/mission/goal.mjs'); }
    expect(read('template_project/.claude/ukit/runtime/mission/goal.mjs')).toMatch(/export (async )?function dispatchStart/);
    expect(read('template_project/.claude/ukit/runtime/mission/hooks.mjs')).toMatch(/dispatchStart\(/);
    for (const f of ['ukit/runtime/mission/goal.mjs', 'ukit/runtime/mission/hooks.mjs', 'hooks/mission-capture.mjs']) expect(read(`.claude/${f}`)).toBe(read(`template_project/.claude/${f}`));
    expect(JSON.parse(read('package.json')).files.some((f) => f.startsWith('template_project'))).toBe(true);
  });
  it('V5-02:026 the exact host version and the capabilities it had at that moment are in the Goal itself', () => {
    expect(cap.runs.run2.hostVersion).toBe('2.1.332 (Claude Code)'); const s = two.kinds('goal.activate', R1)[0].data.support;
    expect(s).toMatchObject({ host: 'claude', mode: 'ukit-continuation', nativeState: { status: 'none' }, fallbackReason: 'native-goal-not-set' }); expect(s.limits).toContain('no-native-goal-set-by-owner');
  });
  it('V5-02:027 task, source and artifact state were read before the first edit, in the live task and before the change of this lane', () => {
    const s = two.steps(R1, 'main'); const edit = s.findIndex((x) => x.tool === 'Edit'); const before = s.slice(0, edit); expect(edit).toBeGreaterThan(0);
    expect(before.some((x) => /ukit mission (status|detail)/.test(JSON.stringify(x.input)))).toBe(true); expect(before.some((x) => /git status/.test(JSON.stringify(x.input)))).toBe(true);
    for (const f of ['src/a.js', 'src/b.js', 'docs/MASTER.md']) expect(before.some((x) => x.tool === 'Read' && JSON.stringify(x.input).includes(f)), f).toBe(true);
    expect(Date.parse(cap.runs.run1.date)).toBeLessThan(Date.parse(cap.runs.run2.date)); expect(cap.runs.run1.candidate.commit).toBe(base.repository.candidateBeforeChange);
  });
  it('V5-02:028 the representative failure was seen on the installed candidate: one changed master line became three requirements', () => {
    const f = base.representativeFailure; expect(cap.judgement.run1.find((x) => x.id === f.line).met).toBe(false); expect(cap.judgement.run2.find((x) => x.id === f.line).met).toBe(true);
    expect(one.at(f.phase).command).toMatch(/^ukit mission .*capture --master docs\/MASTER\.md$/); expect(one.at(f.phase).out).not.toMatch(/1 new requirement/); expect(two.at(f.phase).out).toMatch(/1 new requirement\(s\) \(R-9\), 3 unchanged/);
  });
  it('V5-02:029 each important case had its expected result before the change, and both runs were judged on exactly those lines', () => {
    const want = load('dispatch-expect'); expect(base.expectedBeforeChange).toContain('dispatch-expect'); const ids = want.expect.map((x) => x.id);
    expect(ids).toEqual(expect.arrayContaining(['direct', 'race', 'replay', 'master', 'host-limit', 'nested', 'native'])); for (const x of want.expect) expect(x.expect.length).toBeGreaterThan(40);
    for (const r of ['run1', 'run2']) expect(cap.judgement[r].map((x) => x.id)).toEqual(ids); expect(want.candidateCommit).toBe(cap.runs.run1.candidate.commit);
  });
  it('V5-02:030 the existing tests that already separate a material failure are named, and they do drive the shipped dispatch', () => {
    const [capTest, race] = base.existingTests.map((x) => read(x.file));
    expect(capTest).toMatch(/eight run freely; the ninth is denied/); expect(race).toMatch(/racers at cap-1 running admit exactly/); for (const t of [capTest, race]) expect(t).toMatch(/template_project\/\.claude/);
  });
  it('V5-02:031 each risk the old checks missed has a regression test, and that risk stays closed through the shipped command', async () => {
    const names = base.addedTests.map((x) => read(x.file)); expect(names[0]).toMatch(/adds only the requirement that is new/); expect(names[1]).toMatch(/binds the workers of its own session only/); expect(names[2]).toMatch(/lets the turn end while the job runs/);
    const c = await setup('a'); await say(c, 'Fix add() in src/a.js.'); const start = (id, brief) => cli(c, 'dispatch', 'start', id, brief);
    const reader1 = await start('r1', 'Read src/a.js and report its exports. Do not change any file.'); const writer = await start('w1', 'Fix add() in src/a.js'); const second = await start('w2', 'Rename add() in src/a.js');
    expect([reader1.exit, writer.exit, second.exit]).toEqual([0, 0, 1]); expect(second.out).toMatch(/REFUSED/); expect(events(c, 'goal.activate')).toHaveLength(1);
    expect(events(c, 'dispatch').find((e) => e.data.toolUseId === 'r1').data.files ?? []).toEqual([]);
  });
  it('V5-02:034 the normal caller was seen working before the runtime was changed', () => {
    expect(cap.judgement.run1.find((x) => x.id === 'race').met).toBe(true); expect(one.kinds('goal.activate', R1)).toHaveLength(1); expect(one.kinds('dispatch', R1)).toHaveLength(3); expect(one.at(R1).exit).toBe(0);
    expect(cap.changes.map((c) => c.commit)).toEqual(['03c718c0', '1696be96']); expect(base.workingBeforeChange).toContain('485f9085');
  });
  it('V5-02:035 the record says who may write what; the shipped runtime keeps the owner STOP and the session as controller of its Goal', () => {
    expect(base.repository.authorized).toHaveLength(2); expect(D.stopped).toMatchObject({ exit: 1 }); expect(D.stopped.out).toMatch(/Owner STOP is in effect/);
    const g = two.kinds('goal.activate', R1)[0]; expect(g.data).toMatchObject({ sessionKey: A }); expect(g.data.support.continuationOwner).toBe('ukit-executor');
  });
  it('V5-02:039 the change leaves the CI files alone and each workflow can still be started by hand', () => {
    expect(cap.changes.flatMap((c) => c.files.map((f) => f.file)).filter((f) => f.startsWith('.github'))).toEqual([]); expect(base.operatorControls).toContain('.github');
    const dir = path.join(REPO, '.github/workflows'); for (const f of fs.readdirSync(dir)) expect(fs.readFileSync(path.join(dir, f), 'utf8'), f).toMatch(/^\s+workflow_dispatch:/m);
  });
  it('V5-02:040 elapsed time was recorded for the same steps before and after, and nothing is claimed from it', () => {
    for (const l of [R0, R1, R3, R4]) { expect(one.at(l).ms, l).toBeGreaterThan(0); expect(two.at(l).ms, l).toBeGreaterThan(0); expect(two.at(l).prompt).toBe(one.at(l).prompt); }
    expect(base.comparison.claim).toMatch(/^none/); expect(cap.timing).toMatch(/No time or resource improvement is claimed/);
  });
  it('V5-02:042 a natural-language long task and /ukit:sol-review reach the same dispatch step', () => {
    expect(two.at(R1).prompt).not.toMatch(/^\//); const ids = [[two, R1], [sol, 'S1 sol-review']].map(([r, l]) => { const d = r.kinds('dispatch', l)[0]; return [d.engine, /"operation":"(\w+)"/.exec(r.text(r.kinds('goal.activate', l)[0]))[1], Object.keys(typeof d.data === 'string' ? {} : d.data).length >= 0]; });
    expect(ids[0]).toEqual(ids[1]); expect(ids[0].slice(0, 2)).toEqual(['claude', 'dispatchStart']);
    expect(respelled(two.at('same call delivered again six times at once').command)).toBe(registered('PreToolUse', 'Agent'));
  });
  it('V5-02:043 eligibility needs an admitted task, a scope the owner has not stopped and support of the host', async () => {
    expect(D.beforeDispatch?.goalId ?? null).toBeNull(); expect(D.first.status).toBe(0); expect(D.afterFirst.slice(-2)).toEqual(['goal.activate', 'dispatch']);
    const s = await setup('a'); await say(s, 'Fix add() in src/a.js.'); await say(s, 'STOP'); expect(refused(await launch(s, 'w1', 'Fix add() in src/a.js'))).toBe(true); expect(events(s, 'dispatch.end')[0].data).toMatchObject({ toolUseId: 'w1', status: 'killed', reason: 'owner-stop' });
    expect(two.kinds('goal.activate', R1)[0].data.support).toMatchObject({ host: 'claude', probe: 'transcript:goal_status' });
    expect(refused(D.overCap)).toBe(true); expect(D.overCap.stdout).toMatch(/claude host limit/);
    expect(two.kinds('goal.activate', R0)).toHaveLength(0); expect(two.kinds('dispatch', R0)).toHaveLength(0);
  });
  it('V5-02:047 a worker inside a worker keeps its parent and adds no owner requirement', () => {
    const inner = two.kinds('dispatch', R4).filter((e) => field(e, 'parentAgent')); expect(inner).toHaveLength(1); const outer = two.kinds('dispatch', R4).find((e) => !field(e, 'parentAgent'));
    expect(field(inner[0], 'goalId')).toBe(field(outer, 'goalId')); expect(two.kinds('goal.activate').filter((e) => e.sessionKey === F)).toHaveLength(1);
    const prompts = two.kinds('prompt', R4).filter((e) => e.data.origin === 'user'); expect(prompts).toHaveLength(1);
    const own = events(D.c, 'dispatch').find((e) => e.data.toolUseId === 'in1').data; expect(own).toMatchObject({ parentAgent: 'ag1', goalId: events(D.c, 'goal.activate')[0].data.goalId }); expect(D.reqAfterNested).toBe(1);
  });
  it('V5-02:048 the path from the installed entry to the owner of the dispatch is the registered command', () => {
    const cmd = registered('PreToolUse', 'Agent'); expect(cmd).toMatch(/hook-chain-runner\.mjs.*mission-capture\.mjs/); expect(respelled(two.at('six first dispatches of one new session at once').command)).toBe(cmd);
    expect(two.kinds('goal.activate', 'after race')).toHaveLength(1); expect(two.kinds('dispatch', 'after race')).toHaveLength(6); expect(D.first).toMatchObject({ status: 0, stdout: expect.stringContaining('"updatedInput"') }); expect(D.first.stdout).not.toContain('permissionDecision'); /* an inheriting dispatch is bound to its lane tier by updatedInput.model alone */ expect(events(D.c, 'dispatch')[0].data.toolUseId).toBe('w1');
  });
  it('V5-02:049 the live events have the schema the shipped store writes and its status command reads', () => {
    const live = two.kinds('goal.activate', R1)[0]; const mine = events(D.c, 'goal.activate')[0]; expect(Object.keys(live.data).sort()).toEqual(Object.keys(mine.data).sort()); expect(Object.keys(live.data.support).sort()).toEqual(Object.keys(mine.data.support).sort());
    const d = events(D.c, 'dispatch')[0].data; for (const k of ['goalId', 'toolUseId', 'subagentType', 'host', 'lane', 'tier', 'effort', 'taskId', 'packet']) { expect(d, k).toHaveProperty(k); expect(two.text(two.kinds('dispatch', R1)[0]), k).toContain(`"${k}":`); }
  });
  it('V5-02:050 a limit or setting that changes between two dispatches is applied to the next one', () => {
    expect(refused(D.overCap)).toBe(true); expect(refused(D.afterRoom)).toBe(false); expect(D.badRoute).toMatchObject({ exit: 1 }); expect(D.badRoute.out).toMatch(/orchestration\.modelTiers\.code must be an object/); expect(D.fixedRoute.exit).toBe(0);
    expect(two.kinds('dispatch.end', R3).map((e) => e.data).filter((x) => x.reason === 'over-cap')).toHaveLength(1);
  });
  it('V5-02:053 the journal is the producer of the evidence; the diagnostics point back to it', () => {
    const g = two.kinds('goal.activate', R1)[0]; expect(g).toMatchObject({ sessionKey: A, engine: 'claude' }); expect(g.id).toMatch(/^[0-9a-f]{40}$/);
    const out = two.at('A after first dispatch').out; expect(out).toContain(g.mission); expect(out).toContain(`prompt ${g.data.promptId}`); expect(out).toMatch(/ukit mission close-check/);
    expect(D.restore.out).toContain(events(D.c, 'goal.activate')[0].data.goalId);
  });
  it('V5-02:054 a later process goes on from the recorded state: same Goal, running workers named, open requirement named', () => {
    const goal = two.kinds('goal.activate', R1)[0].data.goalId; expect(two.at(R2).command).toContain(`--resume ${A}`); for (const e of two.kinds('dispatch', R2)) expect(field(e, 'goalId')).toBe(goal); expect(two.kinds('goal.activate', R2)).toHaveLength(0);
    expect(D.restore.out).toMatch(/w1 \[running\].*await its result \(do not relaunch\)/); expect(D.restore.out).toMatch(/R-1 \(P-1\) \[active\] Fix add\(\)/);
  });
  it('V5-02:055 ready means policy, settings and running work all allow it, and each one alone refuses it', () => {
    const why = [D.stopped.out, D.badRoute.out, D.overCap.stdout]; expect(why[0]).toMatch(/Owner STOP/); expect(why[1]).toMatch(/Invalid route settings/); expect(why[2]).toMatch(/2 subagents already running/); expect(D.fixedRoute.out).toMatch(/dispatch k3 on goal/);
  });
  it('V5-02:056 an install over the running mission and stored limits keep their meaning', () => {
    expect(two.at('reinstall over the running mission')).toMatchObject({ exit: 0, command: 'ukit install' }); expect(two.at('A after reinstall').out).toBe(two.at('A after first dispatch').out);
    expect(cap.scope.configuration).toMatch(/hostSubagentLimits\.claude = 2/); expect(two.kinds('dispatch', R3).length).toBeGreaterThanOrEqual(3); expect(D.overCap.stdout).toMatch(/^.*2 subagents already running/);
  });
  it('V5-02:058 the older tool name Task is still accepted, and an unreadable call is refused without a journal entry', () => {
    expect(D.first.status).toBe(0); expect(D.afterFirst.filter((k) => k === 'dispatch')).toHaveLength(1);
    expect(D.garbage.status).toBe(0); expect(D.garbage.stdout).toMatch(/"permissionDecision":"deny".*could not parse this tool-call payload/);
  });
  it('V5-02:015 one session makes every edit, the workers only read, and a lower host limit is respected', () => {
    for (const s of two.steps(R1)) if (['Edit', 'Write'].includes(s.tool)) expect(s.by).toBe('main'); expect(two.steps(R1, 'main').filter((s) => s.tool === 'Edit')).toHaveLength(2);
    expect(two.steps(R1, 'subagent').filter((s) => s.tool).every((s) => s.tool === 'Read')).toBe(true);
    const over = two.kinds('dispatch.end', R3).find((e) => e.data.reason === 'over-cap'); const seq = two.at(R3).events; let running = 0; let top = 0;
    for (const e of seq) { if (e.kind === 'dispatch') running += 1; if (e.kind === 'dispatch.end') running -= 1; if (e !== over && e.kind === 'dispatch' && field(e, 'toolUseId') !== over.data.toolUseId) top = Math.max(top, running); }
    expect(over).toBeTruthy(); expect(top).toBeLessThanOrEqual(2); expect(refused(D.overCap)).toBe(true);
  });
  it('V5-02:087 the host reports its Goal as met; UKit records that this is not closure and its own check stays open', () => {
    const c = two.kinds('goal.continuation', R5).map((e) => e.data); expect(c.map((x) => x.native.status)).toEqual(['active', 'met']); expect(c[1]).toMatchObject({ nativeMetIsNotClosure: true, terminalOutcome: 'COMPLETE_AND_STOP' });
    expect(two.at('N close-check').exit).toBe(1); expect(json(two, 'N close-check')).toMatch(/not-closable/); expect(two.kinds('goal.close').filter((e) => e.sessionKey === N)).toHaveLength(0);
  });
  it('V5-02:091 trigger, input, returned state and side effect of the native Goal are recorded from the host', () => {
    expect(two.at(R5).prompt).toMatch(/^\/goal npm test passes and src\/b\.js has/); const [first, last] = two.kinds('goal.continuation', R5).map((e) => e.data);
    expect(first.native).toMatchObject({ status: 'active', version: '2.1.332' }); expect(two.at(R5).prompt).toContain(first.native.condition); expect(first.inputs).toContain('native-goal:active'); expect(first).toMatchObject({ owner: 'ukit-stop-gate', terminalOutcome: 'CONTINUE_REQUIRED' });
    expect(last).toMatchObject({ owner: 'none' }); expect(last.inputs).toEqual(['ukit-stop:release', 'native-goal:met']); expect(two.at('final').diff).toMatch(/\+\/\/ Returns the product/);
  });
});
