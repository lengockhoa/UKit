// @test-size medium
// Conditions recorded before the run, host idle limit, admission bounds, late branches and signal hand-off, on the shipped
// runtime. Plan: 12 cases, one temp project per case, all removed at the end.
import { spawn } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fs, os, path, spawnSync, REPO, installBase, removeTmp, cleanEnv, project,
} from '../../mission/w81InstalledPathHarness.js';
import {
  cleanRoots, setup, loadGraph, persistGraph, setPlan, startJob, endJob, setNext, recordPrompt, closureCheck, dispatchEnd, lib, plan, start, events,
} from '../../mission/w81SemanticsHarness.js';
import { nextStep, updateMilestone } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { buildDecompositionPlan } from '../../../template_project/.claude/ukit/runtime/context-budget-policy.mjs';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { readActive, missionDir } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { buildPreflightBatch } from '../../../src/decision/preflight.js';
import { runShadowDecisions } from '../../../src/decision/shadow.js';
import { batches, commitAll, linkDeps, suiteFiles, write } from '../b48/l5-installed.js';
import { useInstalledProject } from '../../index/w97PlaybookCallersHarness.js';
import { makeWorld, load } from '../../hooks/w62SolHarness.js';

beforeAll(installBase);
afterAll(async () => { removeTmp(); await cleanRoots(); });

// ---- host idle limit: the host kills a process that printed nothing for `idleMs`
const WORKER = `
import path from 'node:path'; import { pathToFileURL } from 'node:url';
const [root, missionId, mode] = process.argv.slice(2);
const m = await import(pathToFileURL(path.join(root, '.claude/ukit/runtime/mission/plan.mjs')).href);
const at = { projectRoot: root, missionId };
console.log('ready');
await m.setPlan({ ...at, objective: 'ship export', milestones: [{ id: 'build', title: 'build' }, { id: 'ship', title: 'ship' }] });
await m.updateMilestone({ ...at, id: 'build', status: 'done' });
await m.startJob({ ...at, jobId: 'gate', kind: 'release-verify', deadlineMs: 600000 });
await m.setNext({ ...at, action: 'read the gate result, then publish' });
console.log('checkpoint written');
if (mode === 'silent') setInterval(() => {}, 1000);
else { let n = 0; const t = setInterval(() => { console.log('tick', n += 1); if (n === 30) { clearInterval(t); } }, 100); }
`;
const underIdleLimit = (args, idleMs) => new Promise((resolve) => {
  const child = spawn(process.execPath, args, { env: cleanEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; let err = ''; let killed = false; let timer = null; const from = Date.now();
  const arm = () => { clearTimeout(timer); timer = setTimeout(() => { killed = true; child.kill('SIGKILL'); }, idleMs); };
  child.stdout.on('data', (d) => { out += d; arm(); });
  child.stderr.on('data', (d) => { err += d; });
  child.on('close', (code, signal) => { clearTimeout(timer); resolve({ out, err, killed, code, signal, ms: Date.now() - from }); });
});
const idleRun = async (mode) => {
  const p = project();
  p.prompt('Build the export and ship it.');
  const file = path.join(p.root, 'worker.mjs'); fs.writeFileSync(file, WORKER);
  return { p, run: await underIdleLimit([file, p.root, path.basename(p.missionDir()), mode], 1500) };
};

describe('b50 c23: interruption, admission and late branches', () => {
  it('V5-02:286 a worker killed at the host idle limit leaves its checkpoint readable by the next process', async () => {
    const { p, run } = await idleRun('silent');
    expect(run, run.err).toMatchObject({ killed: true, signal: 'SIGKILL', code: null });
    expect(run.out).toContain('checkpoint written');
    const kept = JSON.parse(p.cli('plan', 'json').out);
    expect(kept.milestones.map((m) => [m.id, m.status])).toEqual([['build', 'done'], ['ship', 'pending']]);
    expect(kept.jobs).toEqual([expect.objectContaining({ jobId: 'gate', status: 'running' })]);
    const restored = p.cli('restore').out;
    expect(restored).toContain('Build the export and ship it.');
    expect(restored).toContain('job gate release-verify running');
    expect(kept.next.action).toBe('read the gate result, then publish');
  }, 30_000);

  it('V5-02:286 a worker that keeps reporting outlives the same limit, so the limit is what stopped the silent one', async () => {
    const { run } = await idleRun('ticking');
    expect(run, run.err).toMatchObject({ killed: false, code: 0, signal: null });
    expect(run.ms).toBeGreaterThan(1500);
  }, 30_000);

  const HOST = { fingerprint: 'h', lanes: ['local-fix'], modelRoles: ['code'], modelIds: { code: 'm-code' }, modelEfforts: { code: ['low', 'medium', 'high'] }, verificationDepths: ['sanity', 'targeted', 'impact', 'full'] };
  const ROUTE = { intent: { kind: 'mutation' }, execution: { mode: 'local-fix', rigor: null, riskFloor: 'none', modelTier: 'code' }, capabilityPolicy: { required: ['impact'], recommended: [] } };
  const plane = (allow) => ({ decisionPlane: { enabled: true, stage: 'canary', checkpoints: { default: 'unic-decision' }, timeoutMs: 2000, ...(allow ? { portableReasoningEfforts: allow } : {}) } });
  const decide = async (effort, allow) => {
    let sent = 0;
    const transport = async () => {
      sent += 1;
      const args = { 'preflight.execution-lane.v1': 'local-fix', 'preflight.model-role.v1': 'code', 'preflight.reasoning-effort.v1': effort, 'preflight.rigor.v1': 'r1', 'preflight.capabilities.v1': 'required-only', 'preflight.verification-depth.v1': 'targeted', 'preflight.lease.v1': '1' };
      return { ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [{ id: 'c', type: 'function', function: { name: 'decide', arguments: JSON.stringify(args) } }] } }] }) };
    };
    const r = await runShadowDecisions({ route: ROUTE, transport, hostCapabilities: HOST, config: plane(allow), env: { UKIT_DECISION_BASE_URL: 'https://unic.example.test', UKIT_DECISION_API_KEY: 'k' } });
    return { sent, status: r.preflight.status, effort: r.preflight.reasoningEffort ?? r.preflight.effort ?? null, text: JSON.stringify(r.preflight) };
  };
  it('V5-03:085 the owner allowlist narrows the efforts the host offers, and an answer outside it is not applied', async () => {
    const offered = (allow) => buildPreflightBatch({ route: ROUTE, hostCapabilities: HOST, config: plane(allow) }).batch.questions.find((x) => x.decisionKey === 'preflight.reasoning-effort.v1')?.candidates;
    expect(offered(['low', 'medium', 'max'])).toEqual(['low', 'medium']);
    expect(offered(null)).toEqual(['low', 'medium', 'high']);
    const refused = await decide('high', ['low', 'medium']);
    expect(refused).toMatchObject({ sent: 1, status: 'fallback' });
    expect(await decide('low', ['low', 'medium']), refused.text).toMatchObject({ sent: 1, status: 'validated' });
    expect(await decide('high', ['low', 'medium', 'high'])).toMatchObject({ sent: 1, status: 'validated' });
  });

  it('V5-03:285 an independent branch added while the release waits for its gate is offered at once, a dependent one is not', async () => {
    const c = await setup();
    const at = lib(c); const base = [{ id: 'build', title: 'build' }, { id: 'ship', title: 'ship' }];
    await setPlan({ ...at, objective: 'ship', milestones: base });
    await updateMilestone({ ...at, id: 'build', status: 'done' });
    await startJob({ ...at, jobId: 'gate', kind: 'release-verify', blocks: 'ship', deadlineMs: 60_000 });
    const waiting = nextStep(plan(c));
    expect(waiting.kind).toBe('await-job');
    expect(waiting.ready).toBeUndefined();
    await setPlan({ ...at, objective: 'ship', milestones: [{ ...base[0], status: 'done' }, base[1], { id: 'announce', title: 'announce', after: ['ship'] }] });
    expect(nextStep(plan(c)).ready).toBeUndefined();
    await setPlan({ ...at, objective: 'ship', milestones: [{ ...base[0], status: 'done' }, base[1], { id: 'announce', title: 'announce', after: ['ship'] }, { id: 'docs', title: 'docs', after: ['build'] }] });
    const n = nextStep(plan(c));
    expect(n).toMatchObject({ kind: 'await-job', ready: { milestone: 'docs' } });
    expect(plan(c).jobs.find((j) => j.jobId === 'gate').status).toBe('running');
  });

  it('V5-04:351 one-area and coupled work have no integration order, and the case is recorded with that measured condition', async () => {
    const split = (files, more) => buildDecompositionPlan({ parentId: 'T', goal: 'g', contextTokens: 400_000, primaryTargets: files, ...more });
    const areas = ['src/a/x.js', 'src/b/y.js', 'src/c/z.js'];
    const wide = split(areas);
    const last = wide.tasks.at(-1);
    expect(last).toMatchObject({ id: 'T.integrate', deps: wide.tasks.slice(0, -1).map((t) => t.id) });
    const one = split(['src/a/x.js']); const coupled = split(areas, { coupled: true });
    expect([one, coupled].map((r) => [r.decompose, r.reason, r.tasks])).toEqual([[false, 'no-clear-boundaries', undefined], [false, 'tightly-coupled', undefined]]);
    const c = await setup(); const g = await loadGraph(c);
    const p = await recordPrompt({ ...lib(c), sessionKey: c.sessionKey, text: 'shared contracts and integration order' });
    const req = g.addRequirement({ promptId: p.prompt.promptId, text: 'shared contracts and integration order' });
    expect(g.cancelRequirement(req.id, '')).toBe(false);
    const reason = `not applicable: ${coupled.reason} (${areas.length} files, one writer)`;
    expect(g.cancelRequirement(req.id, reason)).toBe(true);
    await persistGraph(g, c);
    expect((await closureCheck({ ...lib(c), sessionKey: c.sessionKey })).cancelled).toEqual([expect.objectContaining({ id: req.id, reason })]);
  });
});

describe('b50 c23: the expectation is on record before the output', () => {
  const EXPECT = 'first admitted, second heavy-cap, after end admitted';
  const heavy = async (heavyCap) => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'o', milestones: [{ id: 'A', title: 'a' }] });
    await setNext({ ...lib(c), action: EXPECT });
    const word = (r) => (r.heavyDenied ? r.jobReason : r.ok === false ? r.reason : 'admitted');
    const one = await start(c, 'h1', { heavy: 'test-suite', heavyCap });
    const two = await start(c, 'h2', { heavy: 'test-suite', heavyCap });
    await dispatchEnd({ ...lib(c), sessionKey: c.sessionKey, toolUseId: 'h1', status: 'completed' });
    const three = await start(c, 'h3', { heavy: 'test-suite', heavyCap });
    const observed = `first ${word(one)}, second ${word(two)}, after end ${word(three)}`;
    await setNext({ ...lib(c), action: 'next', verified: observed, result: observed === EXPECT ? 'ok' : 'fail' });
    return { trace: plan(c).trace.at(-1), firstRun: events(c, 'dispatch')[0], two };
  };
  it('V5-04:368 heavy-job budget: the expected admissions are recorded first and then match the real ones', async () => {
    const { trace, firstRun, two } = await heavy(1);
    expect(trace).toMatchObject({ next: EXPECT, executed: EXPECT, result: 'ok' });
    expect(trace.nextAt).toBeLessThanOrEqual(firstRun.ts);
    expect(firstRun.ts).toBeLessThanOrEqual(trace.at);
    expect(two).toMatchObject({ heavyDenied: true, owner: 'h1', heavyRunning: 1, heavyCap: 1 });
  });
  it('V5-04:368 a budget of two breaks the same expectation and is recorded as failed', async () => {
    const { trace } = await heavy(2);
    expect(trace).toMatchObject({ next: EXPECT, executed: 'first admitted, second admitted, after end admitted', result: 'fail' });
  });

  const batchRun = (failing) => {
    const p = project();
    const suite = Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((n) => [n, { cases: 2, ...(failing && n === 'd' ? { fail: 1 } : {}) }]));
    for (const [rel, text] of Object.entries(suiteFiles(suite))) write(p.root, rel, text);
    spawnSync('git', ['init', '-q'], { cwd: p.root }); linkDeps(p.root); commitAll(p.root);
    p.prompt('Run the whole suite in batches.');
    write(p.root, 'plan.json', JSON.stringify({ objective: 'suite', milestones: [{ id: 'A', title: 'a' }] }));
    p.cli('plan', 'set', path.join(p.root, 'plan.json'));
    const want = 'exit 0 PASS 3/3 batches 5 files 10 tests';
    expect(p.cli('plan', 'next', want).code).toBe(0);
    const r = batches(p.root, ['run', '--json', '--batch-files', '2'], cleanEnv({ UKIT_UVE_SLOTS_DIR: path.join(p.root, '.ukit/slots') }));
    expect(r.json, `${r.out}${r.err}`.slice(0, 800)).toBeTruthy();
    const got = `exit ${r.code} ${r.json.verdict} ${r.json.batches.completed}/${r.json.batches.planned} batches ${r.json.inventory.files} files ${r.json.inventory.tests} tests`;
    p.cli('plan', 'next', 'report', '--verified', got, '--result', got === want ? 'ok' : 'fail');
    return { r, want, got, trace: JSON.parse(p.cli('plan', 'json').out).trace.at(-1) };
  };
  it('V5-04:391 sequential batches: the expected aggregate is recorded first, then the real run matches it and nothing overlaps', () => {
    const { r, want, trace } = batchRun(false);
    expect(trace).toMatchObject({ next: want, executed: want, result: 'ok' });
    expect(trace.nextAt).toBeLessThan(r.ops[0].at);
    const names = r.ops.map((o) => o.n);
    expect(names.filter((n) => !n.endsWith(':end')).sort()).toEqual(['a#0', 'a#1', 'b#0', 'b#1', 'c#0', 'c#1', 'd#0', 'd#1', 'e#0', 'e#1']);
    names.forEach((n, i) => { if (i % 2) expect(n).toBe(`${names[i - 1]}:end`); });
    expect(new Set(r.ops.map((o) => o.pid)).size).toBeGreaterThanOrEqual(3);
  }, 120_000);
  it('V5-04:391 one failing case breaks the recorded expectation and the aggregate is not a pass', () => {
    const { r, want, got, trace } = batchRun(true);
    expect(r.code).not.toBe(0);
    expect(r.json.verdict).not.toBe('PASS');
    expect(trace).toMatchObject({ next: want, executed: got, result: 'fail' });
  }, 120_000);

  it('V5-04:414 STOP, a failed job and a takeover: each expected line is recorded before its run and judged on the output', () => {
    const p = project();
    p.prompt('Build and ship the export.');
    write(p.root, 'plan.json', JSON.stringify({ objective: 'ship', milestones: [{ id: 'A', title: 'a' }] }));
    p.cli('plan', 'set', path.join(p.root, 'plan.json'));
    const judged = [];
    const judge = (want, act) => {
      p.cli('plan', 'next', want);
      const got = act();
      p.cli('plan', 'next', 'continue', '--verified', got, '--result', got === want ? 'ok' : 'fail');
      const t = JSON.parse(p.cli('plan', 'json').out).trace.at(-1);
      expect(t.nextAt).toBeLessThanOrEqual(t.at);
      judged.push([t.next, t.executed, t.result]);
    };
    judge('failed job -> recover-job', () => {
      p.cli('plan', 'job', 'start', 'gate', 'release-verify');
      p.cli('plan', 'job', 'end', 'gate', 'failure', 'exit 1');
      return `failed job -> ${nextStep(JSON.parse(p.cli('plan', 'json').out)).kind}`;
    });
    const as = (s, op) => { const r = p.cli('--session', s, 'controller', op); return `${r.code} ${/controller-held|stale-generation|generation \d+/.exec(r.out)?.[0] ?? r.out.trim().slice(0, 120)}`; };
    judge('held -> 1 controller-held; after release -> 0 generation 2; old owner -> 1 controller-held', () => {
      as('a', 'acquire'); const held = as('b', 'acquire');
      as('a', 'release'); const next = as('b', 'acquire');
      return `held -> ${held}; after release -> ${next}; old owner -> ${as('a', 'acquire')}`;
    });
    as('b', 'release');
    const before = p.agent('w0', 'Edit src/a.js').verdict;
    judge('STOP -> new worker deny', () => { p.prompt('stop'); return `STOP -> new worker ${p.agent('w1', 'Edit src/b.js').verdict?.permissionDecision}`; });
    expect(before?.permissionDecision).not.toBe('deny');
    expect(judged).toEqual(judged.map(([want]) => [want, want, 'ok']));
    expect(judged).toHaveLength(3);
  }, 60_000);
});

describe('b50 c23: signals reach the next caller', () => {
  const p = useInstalledProject();
  it('V5-06:078 language, risk, lane and ambiguity signals reach the hook output, the route record, the mission record and Codex', async () => {
    fs.cpSync(path.join(REPO, 'template_user/playbooks'), path.join(p.home, '.ukit/playbooks'), { recursive: true });
    const recorded = (sid) => JSON.parse(fs.readFileSync(path.join(missionDir(p.root, readActive(p.root).sessions[sid].missionId), 'playbook-active.json'), 'utf8'));
    const clear = [
      ['Fix the profile crash when the avatar is empty', 'recommend-only', false],
      ['Sửa lỗi crash ở trang hồ sơ khi avatar trống', 'recommend-only', false],
      ['Fix the login bug that lets a user bypass the auth token check', 'auto-run-primary', true],
      ['Sửa lỗi bỏ qua kiểm tra quyền đăng nhập trong auth token', 'auto-run-primary', true],
    ];
    // the host runs the capture hook before the router, for every prompt and every session
    const sent = async (prompt, sid) => { await runHook({ projectRoot: p.root, deadlineMs: 6000, payload: { session_id: sid, hook_event_name: 'UserPromptSubmit', cwd: p.root, prompt } }); return p.hook(prompt, sid); };
    for (const [i, [prompt, policy, risky]] of clear.entries()) {
      const h = await sent(prompt, `s${i}`); const st = p.routeState(h.sid); const mission = recorded(h.sid); const c = p.codex(prompt);
      expect(st, prompt).toMatchObject({ playbookId: 'bug-fix', policyMode: policy, executionMode: 'find-cause' });
      expect(mission.id, prompt).toBe('bug-fix');
      for (const text of [h.out ?? h.stdout, c.out]) {
        expect(text, prompt).toContain('<ukit-playbook id="bug-fix">');
        expect(/discover-security/.test(text), prompt).toBe(risky);
        expect(/code-tier worker \(bug-debugger\)/.test(text), prompt).toBe(true);
      }
      expect(st.completionState).toMatchObject({ claimAllowed: false, missingEvidence: expect.arrayContaining(['write-evidence', 'verification-evidence']) });
    }
    const mixed = 'Add a CSV export endpoint with pagination to the orders service and fix the crash in the login page';
    const h = await sent(mixed, 's9'); const c = p.codex(mixed); const st = p.routeState(h.sid);
    expect(st).toMatchObject({ playbookId: null, playbookReason: 'ambiguous-route' });
    expect(st.playbookCandidates).toContain('bug-fix');
    for (const text of [h.out ?? h.stdout, c.out]) {
      expect(/playbook candidates: ([^—\n]+) —/i.exec(text)?.[1].trim().split(', '), text.slice(0, 1500)).toEqual(st.playbookCandidates);
      expect(text).not.toContain('<ukit-playbook');
    }
  }, 60_000);
});

describe('b50 c23: reviewer recovery applies only where the review can run', () => {
  it('V5-07:374 without a reviewer Claude Code gets the recovery state, on Codex and omp the case is recorded as not applicable with its reason', async () => {
    const w = makeWorld('c23');
    try {
      const rev = await load('sol-review.mjs');
      const noCodex = { ...process.env, PATH: path.join(w.tmp, 'empty'), CLAUDE_CODE_SESSION_ID: 'c23' };
      const missing = await rev.preflight({ projectRoot: w.tmp, env: { ...noCodex, UKIT_HARNESS: 'claude' } });
      expect(missing).toMatchObject({ ok: false, code: 'codex-cli-missing' });
      for (const host of ['codex', 'omp']) {
        // the reviewer is installed here, so only the host decides
        const r = await rev.preflight({ projectRoot: w.tmp, env: { ...process.env, UKIT_HARNESS: host } });
        expect(r, host).toMatchObject({ ok: false, code: 'not-claude-code' });
        expect(r.message).toMatch(/hook gate/);
        const s = spawnSync(process.execPath, [path.join(REPO, 'template_project/.claude/ukit/runtime/sol-review.mjs'), 'status', '--session', 'c23', '--root', w.tmp], { env: { ...process.env, UKIT_HARNESS: host }, encoding: 'utf8', timeout: 30_000 });
        const { adapter } = JSON.parse(s.stdout.trim().split('\n').at(-1));
        expect(adapter?.planFinalReview, `${host} ${s.stdout.slice(-600)}`).toMatchObject({ supported: false, reason: expect.stringMatching(/Claude Code hook gate/) });
      }
      expect(w.calls()).toEqual([]);
      const own = rev.adapterCapabilities({ UKIT_HARNESS: 'claude', CLAUDE_CODE_SESSION_ID: 'c23' });
      expect(own.planFinalReview.supported).toBe(true);
    } finally { w.cleanup(); }
  }, 60_000);
});
