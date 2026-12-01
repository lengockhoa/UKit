// /ukit:sol-review integration: the router binds an owner-typed activation to the minted task, the typed
// UserPromptSubmit line never writes route state, quoted mentions route normally, and the completion gate
// demands Sol approvals only for an active task (WAIT while a job runs, ĐẠT bound to the current diff).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { recordExecutionReceipt, readExecutionLedger, evaluateCompletion, solReviewFingerprint } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

const ROOT = path.resolve('.');
const HOOK = path.join(ROOT, 'template_project/.claude/hooks/skill-router.sh');
const sol = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/sol-review.mjs')).href);
const SID = 'sol-int-sess';
let tmp; let n = 0;

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-solint-')));
  fs.mkdirSync(path.join(tmp, '.claude/skills/debugging-toolkit'), { recursive: true });
  fs.writeFileSync(path.join(tmp, '.claude/skills/debugging-toolkit/SKILL.md'), '# d\n');
  fs.cpSync(path.join(ROOT, 'template_project/.claude/ukit/runtime'), path.join(tmp, '.claude/ukit/runtime'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'template_project/.claude/ukit/index'), path.join(tmp, '.claude/ukit/index'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  const g = (...x) => execFileSync('git', x, { cwd: tmp, stdio: 'ignore' });
  g('init', '-q'); g('add', '.'); g('-c', 'user.email=a@b', '-c', 'user.name=t', 'commit', '-qm', 'i');
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const env = () => ({ ...process.env, CLAUDE_PROJECT_DIR: tmp, UKIT_HOOK_DEADLINE_MS: '20000', HOME: path.join(tmp, '.h'), USERPROFILE: path.join(tmp, '.h') });
const routeState = () => { const f = path.join(tmp, '.claude/ukit/skill-router-state.json'); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; };
const hook = (payload) => { execFileSync(HOOK, [], { cwd: tmp, env: env(), input: JSON.stringify({ session_id: SID, ...payload }), encoding: 'utf8' }); return routeState(); };
const expansion = (args) => hook({ hook_event_name: 'UserPromptExpansion', expansion_type: 'slash_command', command_name: 'ukit:sol-review', command_args: args, command_source: 'project', prompt: `/ukit:sol-review ${args}` });
const solFile = () => { const d = path.join(tmp, '.ukit/storage/sol-review'); return path.join(d, fs.readdirSync(d).find((f) => f.endsWith('.json'))); };
const patchSol = (fn) => { const f = solFile(); const s = JSON.parse(fs.readFileSync(f, 'utf8')); fn(s); fs.writeFileSync(f, JSON.stringify(s)); };
const rec = (tool_name, tool_input, tool_response = {}) => recordExecutionReceipt({ projectRoot: tmp, harness: 'claude',
  payload: { session_id: SID, tool_name, tool_input, tool_response, tool_use_id: `tu-${++n}` } });
const gate = async () => evaluateCompletion({ state: routeState(), ledger: (await readExecutionLedger(tmp, { session_id: SID })) || {}, cwd: tmp });
const doWork = async () => {
  await rec('Read', { file_path: path.join(tmp, 'src/a.js') }, { file: { content: 'x' } });
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 2;\n');
  await rec('Edit', { file_path: path.join(tmp, 'src/a.js') }, { success: true });
  await rec('Bash', { command: 'yarn vitest run tests/a.test.js' }, { stdout: 'Tests 1 passed (1)', stderr: '', exit_code: 0 });
};

describe('/ukit:sol-review router + completion integration (fixture)', () => {
  it('the typed UserPromptSubmit line writes no route state; the expansion mints a task and binds the activation', async () => {
    expect(hook({ hook_event_name: 'UserPromptSubmit', prompt: '/ukit:sol-review Fix the bug in src/a.js so a equals 2' })).toBeNull();
    sol.writeActivation(tmp, { sessionId: SID, goal: 'Fix the bug in src/a.js so a equals 2' });
    const s = expansion('Fix the bug in src/a.js so a equals 2');
    expect(s?.taskInstanceId).toBeTruthy();
    const st = sol.readSolState(tmp, SID);
    expect(st.activeTaskId).toBe(s.taskInstanceId);
    expect(st.tasks.pending).toBeUndefined();
    expect(sol.activeFor(tmp, SID, s.taskInstanceId)).toBeTruthy();
  }, 60000);

  it('a quoted mention of the command routes as a normal prompt and activates nothing', async () => {
    const s = hook({ hook_event_name: 'UserPromptSubmit', prompt: 'the team said "/ukit:sol-review fix it" is slow, fix the bug in src/a.js' });
    expect(s?.taskInstanceId).toBeTruthy();
    expect(sol.readSolState(tmp, SID)).toBeNull();
  }, 60000);

  it('the gate demands nothing extra when the mode is not active', async () => {
    hook({ hook_event_name: 'UserPromptSubmit', prompt: 'Fix the bug in src/a.js so a equals 2' });
    await doWork();
    const g = await gate();
    expect(g.missingEvidence.filter((m) => m.startsWith('sol-review'))).toEqual([]);
  }, 60000);

  it('active mode: plan + final approvals are required; WAIT while a job runs; ĐẠT binds to the exact diff', async () => {
    sol.writeActivation(tmp, { sessionId: SID, goal: 'Fix the bug in src/a.js so a equals 2' });
    const s = expansion('Fix the bug in src/a.js so a equals 2');
    await doWork();
    let g = await gate();
    expect(g.complete).not.toBe(true);
    expect(g.missingEvidence).toEqual(expect.arrayContaining(['sol-review-plan-approval', 'sol-review-final-approval']));

    const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{},20000)'], { stdio: 'ignore' });
    try {
      patchSol((st) => { st.tasks[s.taskInstanceId].jobs = [{ id: 'job-1', status: 'running', pid: child.pid }]; });
      g = await gate();
      expect(g.wait).toBe(true);
      expect(g.waitingOn).toBe('sol-review:job-1');
    } finally { child.kill(); }

    const fp = solReviewFingerprint(tmp);
    patchSol((st) => { const t = st.tasks[s.taskInstanceId]; t.jobs = []; t.plan = { verdict: 'ĐỒNG Ý' }; t.final = { verdict: 'ĐẠT', fingerprint: fp }; });
    g = await gate();
    expect(g.missingEvidence.filter((m) => m.startsWith('sol-review'))).toEqual([]);

    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 3;\n');
    g = await gate();
    expect(g.missingEvidence).toContain('sol-review-final-approval');
    expect(g.missingEvidence).not.toContain('sol-review-plan-approval');
  }, 60000);

  it('a cancelled (owner STOP) task stops demanding approvals and is never approved', async () => {
    sol.writeActivation(tmp, { sessionId: SID, goal: 'Fix the bug in src/a.js so a equals 2' });
    const s = expansion('Fix the bug in src/a.js so a equals 2');
    sol.cancelSession(tmp, SID, 'owner-stop');
    expect(sol.activeFor(tmp, SID, s.taskInstanceId)).toBeNull();
    const st = sol.readSolState(tmp, SID);
    expect(st.tasks[s.taskInstanceId]?.final?.verdict).not.toBe('ĐẠT');
  }, 60000);
});

describe('Sol advisor hint in the router output (fixture)', () => {
  const run = (prompt, extraEnv = {}) => execFileSync(HOOK, [], { cwd: tmp, env: { ...env(), ...extraEnv }, input: JSON.stringify({ session_id: SID, hook_event_name: 'UserPromptSubmit', prompt }), encoding: 'utf8' });
  const BIG = 'Refactor the authentication middleware across src/auth and migrate the session store to Redis, then fix the race in token refresh';
  it('default (owner decision): no advisor line even on non-trivial prompts — Sol is used on demand', () => {
    expect(run(BIG)).not.toContain('[ukit-skill-router] Sol: ');
  }, 60000);

  it('opt-in autoHint: non-trivial prompts get one advisor line; trivial prompts and the advisor child get none', () => {
    fs.mkdirSync(path.join(tmp, '.ukit/storage'), { recursive: true });
    fs.writeFileSync(path.join(tmp, '.ukit/storage/config.json'), JSON.stringify({ solReview: { advisor: { autoHint: true } } }));
    const big = run(BIG);
    expect(big.match(/\[ukit-skill-router\] Sol: /g) || []).toHaveLength(1);
    expect(big).toContain('sol-review.mjs advise');
    expect(run('fix typo in README')).not.toContain('[ukit-skill-router] Sol: ');
    expect(run('Refactor the authentication middleware across src/auth and migrate the session store to Redis, then fix the race in token refresh', { UKIT_SOL_ADVISOR: '1' })).not.toContain('[ukit-skill-router] Sol: ');
  }, 60000);
});

describe('/ukit:sol-review through the shipped settings.json chain (fixture)', () => {
  const runChain = (extraEnv, payloadExtra = {}) => {
    fs.cpSync(path.join(ROOT, 'template_project/.claude/hooks'), path.join(tmp, '.claude/hooks'), { recursive: true });
    const settings = JSON.parse(fs.readFileSync(path.join(ROOT, 'template_project/.claude/settings.json'), 'utf8'));
    const entry = settings.hooks.UserPromptExpansion.find((e) => new RegExp(e.matcher).test('ukit:sol-review'));
    const cmd = entry.hooks[0].command.replaceAll('$CLAUDE_PROJECT_DIR', tmp);
    const payload = { session_id: SID, hook_event_name: 'UserPromptExpansion', expansion_type: 'slash_command', command_name: 'ukit:sol-review',
      command_args: 'Fix the bug in src/a.js', command_source: 'project', prompt: '/ukit:sol-review Fix the bug in src/a.js', cwd: tmp, ...payloadExtra };
    try {
      const out = execFileSync('sh', ['-c', cmd], { cwd: tmp, env: { ...env(), ...extraEnv }, input: JSON.stringify(payload), encoding: 'utf8' });
      return { code: 0, out };
    } catch (e) { return { code: e.status, out: `${e.stdout || ''}`, err: `${e.stderr || ''}` }; }
  };

  it('missing main-model evidence blocks expansion and writes neither sol state nor route state', () => {
    const r = runChain({});
    expect(r.out + (r.err || '')).toMatch(/block/i);
    expect(fs.existsSync(path.join(tmp, '.ukit/storage/sol-review'))
      && fs.readdirSync(path.join(tmp, '.ukit/storage/sol-review')).some((f) => f.endsWith('.json') && JSON.parse(fs.readFileSync(path.join(tmp, '.ukit/storage/sol-review', f), 'utf8')).tasks?.pending)).toBeFalsy();
    expect(routeState()).toBeNull();
  }, 60000);

  it('a passing preflight runs the whole chain: context replayed, task minted by skill-router, activation bound', () => {
    fs.mkdirSync(path.join(tmp, 'bin'), { recursive: true });
    const fake = fs.readFileSync(path.join(ROOT, 'tests/hooks/solReview.test.js'), 'utf8').match(/const FAKE = `([\s\S]*?)`;/)[1].replaceAll('\\\\n', '\\n');
    fs.writeFileSync(path.join(tmp, 'bin/codex'), fake, { mode: 0o755 });
    fs.mkdirSync(path.join(tmp, 'ch'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'ch/config.toml'), '[models.unic-sol]\nx = 1\n');
    fs.writeFileSync(path.join(tmp, 'tr.jsonl'), `${JSON.stringify({ type: 'assistant', isSidechain: false, message: { model: 'claude-opus-5-5' } })}\n`);
    const r = runChain({ PATH: `${path.join(tmp, 'bin')}${path.delimiter}${process.env.PATH}`, CODEX_HOME: path.join(tmp, 'ch') }, { transcript_path: path.join(tmp, 'tr.jsonl') });
    expect(r.code).toBe(0);
    expect(r.out).toContain('[ukit sol-review ACTIVE]');
    expect(r.out).toContain('[ukit-skill-router]');
    const s = routeState();
    expect(s?.taskInstanceId).toBeTruthy();
    expect(sol.readSolState(tmp, SID).activeTaskId).toBe(s.taskInstanceId);
  }, 60000);

  it('a non-Claude-Code harness is refused before any state write', () => {
    const r = runChain({ UKIT_HARNESS: 'omp' });
    expect(r.out + (r.err || '')).toMatch(/block/i);
    expect(routeState()).toBeNull();
  }, 60000);
});

describe('sol-review CLI replay of a legacy 17-attempt state', () => {
  const FAKE = `#!/usr/bin/env node
const fs = require('fs'); const path = require('path');
const a = process.argv.slice(2);
const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
if (a[0] === 'exec') {
  const dir = process.env.FAKE_DIR; fs.readFileSync(0, 'utf8');
  const n = fs.readdirSync(dir).filter((f) => f.startsWith('call-')).length + 1;
  fs.writeFileSync(path.join(dir, 'call-' + n + '.txt'), 'x');
  fs.writeFileSync(val('-o'), fs.readFileSync(path.join(dir, 'r' + n + '.json'), 'utf8'));
}
process.exit(0);
`;
  it('counter-review first (no codex), one adjudication round, then PRIMARY_DECISION; later calls never spawn', () => {
    const fdir = path.join(tmp, 'fakedir'); fs.mkdirSync(fdir); fs.mkdirSync(path.join(tmp, 'fbin'));
    fs.writeFileSync(path.join(tmp, 'fbin/codex'), FAKE, { mode: 0o755 });
    fs.appendFileSync(path.join(tmp, '.git/info/exclude'), 'fakedir/\nfbin/\n.ukit/\nplan.md\ncounter.json\n');
    fs.mkdirSync(path.join(tmp, '.ukit/storage/sol-review'), { recursive: true });
    fs.writeFileSync(path.join(tmp, '.ukit/storage/sol-review', `${SID}.json`), JSON.stringify({ schema: 'ukit-sol-review/1', sessionId: SID, worktree: tmp, activeTaskId: 'T',
      tasks: { T: { goal: 'g', preflight: { details: {} }, jobs: [], cancelled: false, final: null,
        plan: { version: 1, hash: 'old', attempts: 17, verdict: 'PHẢN BIỆN', grounds: ['production isolation is not fail-closed', 'rollback path is undefined'], text: 'old', at: null } } } }));
    fs.writeFileSync(path.join(tmp, 'plan.md'), 'new plan\n');
    fs.mkdirSync(path.join(tmp, '.ukit/storage/cache/route-state'), { recursive: true }); fs.writeFileSync(path.join(tmp, '.ukit/storage/cache/route-state', `${SID}.json`), JSON.stringify({ sessionId: SID, engine: 'claude', taskInstanceId: 'T' })); // the router's committed route (E1 binds to it)
    const run = (extra = []) => {
      const r = spawnSync(process.execPath, [path.join(ROOT, 'template_project/.claude/ukit/runtime/sol-review.mjs'), 'plan', '--session', SID, '--root', tmp, '--plan-file', path.join(tmp, 'plan.md'), ...extra],
        { cwd: tmp, encoding: 'utf8', env: { ...env(), CLAUDE_CODE_SESSION_ID: SID, CLAUDE_SESSION_ID: '', OMP_SESSION_ID: '', CODEX_SESSION_ID: '', PATH: `${path.join(tmp, 'fbin')}${path.delimiter}${process.env.PATH}`, FAKE_DIR: fdir } });
      return { code: r.status, out: JSON.parse(r.stdout.trim().split('\n').pop()) };
    };
    const calls = () => fs.readdirSync(fdir).filter((f) => f.startsWith('call-')).length;
    const first = run();
    expect(first.code).toBe(3); expect(first.out.status).toBe('counter-review-required'); expect(first.out.ids).toHaveLength(2);
    expect(calls()).toBe(0);
    fs.writeFileSync(path.join(fdir, 'r1.json'), JSON.stringify({ verdict: 'PHẢN BIỆN', grounds: ['g'], findings: first.out.ids.map((ref) => ({ ref, status: 'open', severity: 'major', blocking: true, root_cause: 'rc', issue: 'still open', evidence: 'e', new_evidence: '' })) }));
    fs.writeFileSync(path.join(tmp, 'counter.json'), JSON.stringify(first.out.ids.map((id) => ({ id, decision: 'REJECTED_WITH_EVIDENCE', evidence: 'verified in src/a.js, behaviour is already fail-closed', action: '' }))));
    const second = run(['--counter-file', path.join(tmp, 'counter.json')]);
    // evidenced rebuttals + no new_evidence from Sol at the cap -> the primary agent's decision stands
    expect(second.code).toBe(0);
    expect(second.out).toMatchObject({ status: 'done', outcome: 'PRIMARY_DECISION', verdict: 'ĐỒNG Ý', mode: 'targeted-final', round: 18 });
    expect(second.out.primaryOverruled.sort()).toEqual([...first.out.ids].sort());
    expect(calls()).toBe(1);
    const third = run(['--counter-file', path.join(tmp, 'counter.json')]);
    expect(calls()).toBe(1);
    expect(third.out.status).toBe('no-material-change');
  }, 60000);
});
