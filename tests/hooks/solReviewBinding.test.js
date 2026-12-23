// E1 regression (3.5.32): an owner-typed /ukit:sol-review must bind its activation to the session route on
// EVERY skill-router exit — not only the normal/cached commits. Before the fix the no-route persist and the
// debounce exits left `tasks.pending` unbound, so the PreToolUse edit gate and Stop obligations were inactive.
// The router runs as the real hook subprocess; `writeActivation` stands in for the gate's passing preflight
// (preflight itself is covered by solReview.test.js).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { readExecutionLedger, evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

const ROOT = path.resolve('.');
const HOOK = path.join(ROOT, 'template_project/.claude/hooks/skill-router.sh');
const sol = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/sol-review.mjs')).href);
const gateHook = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/hooks/sol-review-gate.mjs')).href);
let tmp; let SID; let seq = 0;

beforeEach(() => {
  SID = `sol-bind-${process.pid}-${++seq}`;
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-solbind-')));
  fs.cpSync(path.join(ROOT, 'template_project/.claude/ukit/runtime'), path.join(tmp, '.claude/ukit/runtime'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'template_project/.claude/ukit/index'), path.join(tmp, '.claude/ukit/index'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  const g = (...x) => execFileSync('git', x, { cwd: tmp, stdio: 'ignore' });
  g('init', '-q'); g('add', '.'); g('-c', 'user.email=a@b', '-c', 'user.name=t', 'commit', '-qm', 'i');
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const addSkill = () => {
  fs.mkdirSync(path.join(tmp, '.claude/skills/debugging-toolkit'), { recursive: true });
  fs.writeFileSync(path.join(tmp, '.claude/skills/debugging-toolkit/SKILL.md'), '# d\n');
};
// UKIT_HARNESS is pinned (empty = Claude Code) so the suite is independent of the host running it.
const env = (extra = {}) => ({ ...process.env, UKIT_HARNESS: '', ...extra, CLAUDE_PROJECT_DIR: tmp, UKIT_HOOK_DEADLINE_MS: '20000', HOME: path.join(tmp, '.h'), USERPROFILE: path.join(tmp, '.h') });
const runRouter = (payload, extraEnv) => execFileSync(HOOK, [], { cwd: tmp, env: env(extraEnv), input: JSON.stringify({ session_id: SID, ...payload }), encoding: 'utf8' });
const sidecarPath = () => path.join(tmp, '.ukit/storage/cache/route-state', `${SID}.json`);
const sidecarRaw = () => (fs.existsSync(sidecarPath()) ? fs.readFileSync(sidecarPath(), 'utf8') : null);
const sidecarTask = () => { const r = sidecarRaw(); return r ? JSON.parse(r).taskInstanceId : null; };
// Owner types the command: the gate's passing preflight writes the pending activation, then the router runs.
const typeSolReview = (goal) => {
  sol.writeActivation(tmp, { sessionId: SID, goal, details: {} });
  return runRouter({ hook_event_name: 'UserPromptExpansion', expansion_type: 'slash_command', command_name: 'ukit:sol-review', command_args: goal, command_source: 'project', prompt: `/ukit:sol-review ${goal}` });
};
const expectBound = () => {
  const id = sidecarTask();
  expect(id).toBeTruthy();
  const st = sol.readSolState(tmp, SID);
  expect(st.tasks.pending).toBeUndefined();
  expect(st.activeTaskId).toBe(id);
  expect(sol.activeFor(tmp, SID, id)).toBeTruthy();
  expect(sol.solObligations(tmp, SID, id).active).toBe(true);
  return id;
};
const preToolEdit = () => gateHook.runHook({ payload: { hook_event_name: 'PreToolUse', session_id: SID, tool_name: 'Edit', tool_input: { file_path: path.join(tmp, 'src/a.js') }, cwd: tmp }, env: { CLAUDE_PROJECT_DIR: tmp } });
const patchSol = (fn) => { const f = path.join(tmp, '.ukit/storage/sol-review', fs.readdirSync(path.join(tmp, '.ukit/storage/sol-review')).find((x) => x.endsWith('.json'))); const s = JSON.parse(fs.readFileSync(f, 'utf8')); fn(s); fs.writeFileSync(f, JSON.stringify(s)); };

describe('/ukit:sol-review binds on every skill-router exit (E1)', () => {
  it('no-route persist path binds the activation to the persisted session route', () => {
    const out = typeSolReview('hi');
    expect(out).not.toMatch(/Route:/); // no skills installed → the no-route persist branch
    expect(JSON.parse(sidecarRaw()).source).toBe('skill-router');
    expectBound();
  }, 60000);

  it('the router stamps the writer engine on the route: a Claude turn writes claude, an omp turn writes omp', () => {
    typeSolReview('hi');
    expect(JSON.parse(sidecarRaw()).engine).toBe('claude');
    runRouter({ hook_event_name: 'UserPromptSubmit', prompt: 'please fix the crash bug in src/a.js', ukit_harness: 'omp' });
    const r = JSON.parse(sidecarRaw());
    expect(r.taskInstanceId).toBeTruthy(); expect(r.engine).toBe('omp');
    // the omp bridge and a Codex run name themselves via UKIT_HARNESS: never stamped as a Claude route
    runRouter({ hook_event_name: 'UserPromptSubmit', prompt: 'please fix the crash bug in src/b.js' }, { UKIT_HARNESS: 'codex' });
    expect(JSON.parse(sidecarRaw()).engine).toBe('codex');
    runRouter({ hook_event_name: 'UserPromptSubmit', prompt: 'please fix the crash bug in src/c.js' }, { UKIT_HARNESS: 'omp' });
    expect(JSON.parse(sidecarRaw()).engine).toBe('omp');
  }, 60000);

  it('requestKey debounce exit binds to the provisional route the sidecar holds', () => {
    addSkill();
    const goal = 'Fix the crash bug in src/a.js so a equals 2';
    typeSolReview(goal);
    const first = expectBound();
    const repeat = typeSolReview(goal); // same requestKey inside the debounce window → no second routing pass
    expect(repeat).not.toMatch(/Route:/); // only the debounce exit prints no route
    expect(JSON.parse(sidecarRaw()).source).toBe('skill-router'); // the finished route is carried forward, not left provisional
    const second = expectBound();
    expect(second).not.toBe(first);
    expect(sol.activeFor(tmp, SID, first)).toBeFalsy();
  }, 60000);

  it('normal routed commit still binds (regression)', () => {
    addSkill();
    const out = typeSolReview('Fix the crash bug in src/a.js so a equals 2');
    expect(out).toMatch(/Route:/);
    expectBound();
  }, 60000);

  it('a read-only-sounding goal keeps the Sol task across a later Write (no parked-contract restore)', async () => {
    addSkill();
    runRouter({ hook_event_name: 'UserPromptSubmit', prompt: 'fix the crash bug in src/a.js please' });
    const old = sidecarTask();
    const goal = 'kiểm tra tính năng tư vấn';
    runRouter({ hook_event_name: 'UserPromptSubmit', prompt: `/ukit:sol-review ${goal}` });
    typeSolReview(goal);
    const id = expectBound();
    expect(id).not.toBe(old);
    runRouter({ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: path.join(tmp, 'notes/plan.md'), content: 'p' } });
    expect(sidecarTask()).toBe(id);
    expect(sol.readSolState(tmp, SID).activeTaskId).toBe(id);
    expect(sol.activeFor(tmp, SID, id)).toBeTruthy();
    // advisor-only: the edit gate never denies, even without plan approval
    const allowed = await preToolEdit();
    expect(allowed.code).toBe(0);
    expect(allowed.stdout).toBe('');
    // an explicit continuation afterwards stays on the Sol task: the old parked contract is gone
    runRouter({ hook_event_name: 'UserPromptSubmit', prompt: 'tiếp tục' });
    expect(sidecarTask()).toBe(id);
  }, 60000);

  it('PreToolUse source edit is allowed before and after plan approval (no-route path)', async () => {
    typeSolReview('hi');
    const id = expectBound();
    const allowed = await preToolEdit();
    expect(allowed.code).toBe(0);
    expect(allowed.stdout).toBe('');
    patchSol((s) => { s.tasks[id].plan = { verdict: 'ĐỒNG Ý' }; });
    const after = await preToolEdit();
    expect(after.stdout).toBe('');
    expect(after.code).toBe(0);
  }, 60000);

  it('an activation the router could not bind never blocks source edits (advisor-only)', async () => {
    sol.writeActivation(tmp, { sessionId: SID, goal: 'g', details: {} }); // router never bound it
    expect((await preToolEdit()).stdout).toBe(''); // advisor-only: never blocks
    sol.cancelSession(tmp, SID, 'test'); // the owner's way out
    expect((await preToolEdit()).stdout).toBe('');
  }, 60000);

  it('a foreign/unverified route replacing the sidecar never switches the edit gate off', async () => {
    typeSolReview('hi');
    expectBound();
    for (const r of [{ engine: 'omp', taskInstanceId: 'omp-task' }, { taskInstanceId: 'unstamped' }, { engine: 'claude', taskInstanceId: 'half', routePublicationIncomplete: true }]) {
      fs.writeFileSync(sidecarPath(), JSON.stringify({ sessionId: SID, ...r }));
      expect((await preToolEdit()).stdout).toBe(''); // advisor-only: gate always passes
    }
  }, 60000);


  it('Stop completion gate adds no sol-review missingEvidence after a no-route activation', async () => {
    typeSolReview('hi');
    expectBound();
    const state = JSON.parse(sidecarRaw());
    const g = await evaluateCompletion({ state, ledger: (await readExecutionLedger(tmp, { session_id: SID })) || {}, cwd: tmp });
    expect(g.missingEvidence.filter((m) => m.startsWith('sol-review'))).toEqual([]);
  }, 60000);

  it('an ordinary owner follow-up prompt keeps the open Sol task (task binding and advisory ledger stay active)', async () => {
    typeSolReview('hi');
    const id = expectBound();
    runRouter({ hook_event_name: 'UserPromptSubmit', prompt: 'nhớ là file nào muốn xoá cũng phải đưa vào ukit update' });
    expect(sidecarTask()).toBe(id);
    expect(sol.activeFor(tmp, SID, id)).toBeTruthy();
    expect(sol.solObligations(tmp, SID, id).active).toBe(true);
    const allowed = await preToolEdit();
    expect(allowed.code).toBe(0);
    expect(allowed.stdout).toBe('');
  }, 60000);

  it('release path: once the independent completion gate marks the task complete (no ĐẠT ever), an unrelated prompt mints a fresh task', async () => {
    typeSolReview('hi');
    const id = expectBound();
    expect(sol.markSolTaskComplete(tmp, SID, id)).toBe(true);
    expect(sol.markSolTaskComplete(tmp, SID, id)).toBe(false); // idempotent
    expect(sol.isSolTaskOpen(sol.readSolState(tmp, SID).tasks[id])).toBe(false);
    runRouter({ hook_event_name: 'UserPromptSubmit', prompt: 'hi there' });
    expect(sidecarTask()).not.toBe(id);
    // An explicit reattach by the owner reopens the task.
    expect(sol.reattachActivation(tmp, { sessionId: SID, taskInstanceId: id })).toBe(true);
    expect(sol.isSolTaskOpen(sol.readSolState(tmp, SID).tasks[id])).toBe(true);
  }, 60000);

  it('release path: after cancel an ordinary prompt mints a fresh task and edits are allowed', async () => {
    typeSolReview('hi');
    const id = expectBound();
    sol.cancelSession(tmp, SID, 'test');
    runRouter({ hook_event_name: 'UserPromptSubmit', prompt: 'hi there' });
    expect(sidecarTask()).not.toBe(id);
    expect((await preToolEdit()).stdout).toBe('');
  }, 60000);

  it('release path: a Sol task whose final verdict is ĐẠT no longer holds the session', () => {
    typeSolReview('hi');
    const id = expectBound();
    patchSol((s) => { s.tasks[id].final = { verdict: 'ĐẠT' }; });
    runRouter({ hook_event_name: 'UserPromptSubmit', prompt: 'hi there' });
    expect(sidecarTask()).not.toBe(id);
  }, 60000);

  it('a normal prompt on the same paths writes no Sol state and binds nothing', async () => {
    runRouter({ hook_event_name: 'UserPromptSubmit', prompt: 'hi' });
    runRouter({ hook_event_name: 'UserPromptSubmit', prompt: 'hi' });
    expect(sol.readSolState(tmp, SID)).toBeNull();
    const task = sidecarTask();
    expect(task).toBeTruthy();
    expect(sol.activeFor(tmp, SID, task)).toBeFalsy();
    expect((await preToolEdit()).stdout).toBe('');
  }, 60000);
});
