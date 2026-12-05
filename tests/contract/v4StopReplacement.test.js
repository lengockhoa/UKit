// UKit v4 Stop replacement — focused contract tests (owner decision 2026-12-06).
// 1. Ending a turn is allowed: no Stop-family registration; legacy entry points are neutral (exit 0, empty stdout).
// 2. Owner STOP is enforced at pre-tool and by the executor, not by Stop.
// 3. Autonomous progress: step A completing makes step B the executor's next action (no Stop refusal involved).
// 4. Concrete dangerous mutations are refused at the operation boundary with action + category + rule ID only.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { evaluateFileGuard, refusalReason, runHook as fileGuard } from '../../template_project/.claude/hooks/protect-files.mjs';
import { runHook as ownerStopGate } from '../../template_project/.claude/hooks/owner-stop-gate.mjs';
import { setPlan, updateMilestone, readPlan, nextStep, publishDecision } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { cleanRoots, setup, feed } from '../mission/_wp3-helpers.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
const T = (p) => path.join(ROOT, 'template_project', p);
const STOP_FAMILY = ['Stop', 'SubagentStop', 'TaskCompleted', 'TeammateIdle'];
const tmpDirs = [];
const tmp = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-v4c-'))); tmpDirs.push(d); return d; };
afterEach(() => { cleanRoots(); while (tmpDirs.length) fs.rmSync(tmpDirs.pop(), { recursive: true, force: true }); });

describe('1. Stop never blocks and never requests another turn', () => {
  it('template settings register no Stop-family hook and nothing references the retired gate', () => {
    const settings = JSON.parse(fs.readFileSync(T('.claude/settings.json'), 'utf8'));
    for (const e of STOP_FAMILY) expect(settings.hooks[e], e).toBeUndefined();
    expect(JSON.stringify(settings.hooks)).not.toMatch(/completion-gate|stop-coordinator/);
  });

  it('retired Stop machinery is gone from the package payload', () => {
    for (const f of ['.claude/ukit/runtime/stop-coordinator.mjs', '.claude/ukit/runtime/loop-state.mjs', '.claude/ukit/runtime/usage-capture.mjs', '.claude/ukit/uiux/stop-reminder.mjs']) {
      expect(fs.existsSync(T(f)), f).toBe(false);
    }
  });

  it.each(['completion-gate.sh', 'task-watchdog.sh'])('legacy %s registration settles neutrally for every Stop-family event', (hook) => {
    const project = tmp();
    for (const event of STOP_FAMILY) {
      for (const active of [false, true]) {
        const r = spawnSync('bash', [T(`.claude/hooks/${hook}`)], {
          input: JSON.stringify({ hook_event_name: event, session_id: 's', stop_hook_active: active, transcript_path: '/nonexistent' }),
          env: { ...process.env, CLAUDE_PROJECT_DIR: project }, encoding: 'utf8', timeout: 15000,
        });
        expect(r.status, `${hook}/${event}`).toBe(0);
        expect(r.stdout, `${hook}/${event}`).toBe('');
        expect(r.stderr).not.toMatch(/block|continue/i);
      }
    }
  });

  it('the shim imports nothing and spawns nothing (static contract)', () => {
    const body = fs.readFileSync(T('.claude/hooks/completion-gate.sh'), 'utf8').split('\n').filter((l) => !l.startsWith('#') && l.trim());
    expect(body).toEqual(['exit 0']);
  });

  it('OMP session_stop observer returns undefined and queues no message (main and subagent)', async () => {
    const { runSessionStop } = await import(T('.omp/hooks/pre/ukit-bridge.js'));
    const project = tmp();
    for (const subagent of [false, true]) {
      const sent = [];
      const pi = { exec: async () => ({ code: 0, stdout: '', stderr: '' }), sendMessage: (m) => sent.push(m), sendUserMessage: (m) => sent.push(m), logger: { warn() {}, info() {} } };
      const ctx = { cwd: project, sessionManager: { getSessionId: () => 'S', getSessionFile: () => path.join(project, 'S.jsonl') }, ...(subagent ? { parentSessionId: 'P' } : {}) };
      expect(await runSessionStop(pi, { type: 'session_stop', session_id: 'S' }, { projectRoot: project, context: ctx })).toBeUndefined();
      expect(sent).toEqual([]);
    }
  });

  it('OMP observer failure is swallowed (no throw becomes a block)', async () => {
    const { runSessionStop } = await import(T('.omp/hooks/pre/ukit-bridge.js'));
    const pi = { exec: async () => { throw new Error('boom'); }, sendMessage() { throw new Error('must not send'); }, logger: { warn() {} } };
    await expect(runSessionStop(pi, null, { projectRoot: '/nonexistent/ukit', context: null })).resolves.toBeUndefined();
  });

  it('measured: zero Stop-triggered model turns across a simulated 25-turn session', () => {
    const settings = JSON.parse(fs.readFileSync(T('.claude/settings.json'), 'utf8'));
    let continuations = 0;
    for (let turn = 0; turn < 25; turn += 1) {
      for (const e of STOP_FAMILY) for (const group of settings.hooks[e] || []) for (const h of group.hooks || []) {
        const r = spawnSync('sh', ['-c', h.command], { input: '{}', encoding: 'utf8' });
        if (r.status === 2 || /"decision"\s*:\s*"block"|"continue"|additionalContext/.test(r.stdout)) continuations += 1;
      }
    }
    expect(continuations).toBe(0);
  });
});

describe('2. Owner STOP is enforced at pre-tool, independent of Stop', () => {
  const writeState = (root, id, extra) => {
    const dir = path.join(root, '.ukit/storage/cache/route-state');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ sessionId: id, taskInstanceId: `t-${id}`, ...extra }));
  };
  it('a stopped session cannot start an edit, shell, publish or subagent; other sessions continue', async () => {
    const root = tmp();
    writeState(root, 'P', { ownerControl: { kind: 'stop', sessionId: 'P', ts: 1 } });
    writeState(root, 'Q', {});
    const call = (tool, sid, input) => ownerStopGate({ projectRoot: root, env: { UKIT_HOOK_CHAIN_RUNNER: '1' }, payload: { tool_name: tool, tool_input: input, session_id: sid } });
    for (const [tool, input] of [['Edit', { file_path: 'a.js' }], ['Bash', { command: 'npm publish' }], ['Agent', { prompt: 'x' }]]) {
      expect((await call(tool, 'P', input)).code, tool).toBe(2);
      expect((await call(tool, 'Q', input)).code, tool).toBe(0);
    }
  });

  it('executor: an owner STOP halts dispatch and publication; a turn ending alone changes nothing', async () => {
    const ctx = await setup();
    await setPlan({ ...ctx, objective: 'goal', milestones: [{ id: 'A', title: 'a' }, { id: 'B', title: 'b' }] });
    const before = nextStep(readPlan(ctx.projectRoot, ctx.missionId));
    // A host turn ending writes nothing: the plan reads the same, still open, not complete/failed/suspended.
    expect(nextStep(readPlan(ctx.projectRoot, ctx.missionId))).toEqual(before);
    expect(before.kind).toBe('milestone');
    await feed(ctx, 'STOP', { ownerStop: true });
    const st = readPlan(ctx.projectRoot, ctx.missionId);
    expect(nextStep(st).kind).toBe('stopped');
    expect(publishDecision(st, { version: '9.9.9' }).decision).toBe('stopped');
    // The STOP survives a status question (not a resume).
    await feed(ctx, 'trạng thái thế nào rồi?');
    expect(nextStep(readPlan(ctx.projectRoot, ctx.missionId)).kind).toBe('stopped');
  });
});

describe('3. Automatic progress runs through the executor (step A → step B)', () => {
  it('completing A makes B the next action without any Stop refusal or owner nudge', async () => {
    const ctx = await setup();
    await setPlan({ ...ctx, objective: 'goal', milestones: [{ id: 'A', title: 'build' }, { id: 'B', title: 'test' }] });
    expect(nextStep(readPlan(ctx.projectRoot, ctx.missionId))).toMatchObject({ kind: 'milestone', milestone: 'A' });
    await updateMilestone({ ...ctx, id: 'A', status: 'in_progress' });
    await updateMilestone({ ...ctx, id: 'A', status: 'done', evidenceRefs: ['run-1'] });
    expect(nextStep(readPlan(ctx.projectRoot, ctx.missionId))).toMatchObject({ kind: 'milestone', milestone: 'B', action: 'Start B: test' });
    await updateMilestone({ ...ctx, id: 'B', status: 'done' });
    expect(nextStep(readPlan(ctx.projectRoot, ctx.missionId)).kind).toBe('complete');
  });

  it('an intermediate release is not the parent goal completion', async () => {
    const ctx = await setup();
    await setPlan({ ...ctx, objective: 'goal', milestones: [{ id: 'R1', title: 'release prerelease' }, { id: 'N', title: 'rust workflow' }] });
    await updateMilestone({ ...ctx, id: 'R1', status: 'done' });
    expect(nextStep(readPlan(ctx.projectRoot, ctx.missionId))).toMatchObject({ kind: 'milestone', milestone: 'N' });
  });
});

describe('4. File guard: concrete dangerous mutations only', () => {
  const root = '/work/proj';
  const g = (tool, input) => evaluateFileGuard({ tool_name: tool, tool_input: input, cwd: root }, { projectRoot: root });

  it.each([
    ['Write', { file_path: '/work/proj/.env' }, 'FG-CRED-ENV'],
    ['Edit', { file_path: '/work/proj/.env.production' }, 'FG-CRED-ENV'],
    ['Write', { file_path: '/work/proj/certs/server.pem' }, 'FG-CRED-KEY'],
    ['Write', { file_path: '/home/u/.ssh/id_ed25519' }, 'FG-CRED-KEY'],
    ['Edit', { file_path: '/home/u/.aws/credentials' }, 'FG-CRED-STORE'],
    ['Write', { file_path: '/work/proj/.git/config' }, 'FG-GIT-INTERNAL'],
    ['Write', { file_path: '/etc/hosts' }, 'FG-SYSTEM-PATH'],
    ['Write', { file_path: 'C:\\Windows\\System32\\drivers\\etc\\hosts' }, 'FG-SYSTEM-PATH'],
    ['Write', { file_path: '/work/proj/.claude/settings.local.json' }, 'FG-OWNER-ASSET'],
    ['NotebookEdit', { notebook_path: '/work/proj/.git/HEAD' }, 'FG-GIT-INTERNAL'],
  ])('%s %j → %s', (tool, input, rule) => {
    expect(g(tool, input)?.ruleId).toBe(rule);
  });

  it.each([
    ['echo X > .env', 'write (redirect)', 'FG-CRED-ENV'],
    ['sed -i s/a/b/ .git/config', 'in-place edit', 'FG-GIT-INTERNAL'],
    ['mv .env backup.txt', 'move', 'FG-CRED-ENV'],
    ['cp evil .git/hooks/pre-commit', 'write (copy)', 'FG-GIT-INTERNAL'],
    ['rm -f ~/.ssh/id_rsa', 'delete', 'FG-CRED-KEY'],
    ['ln -sf /tmp/x .git/HEAD', 'write (copy)', 'FG-GIT-INTERNAL'],
    ['bash -c "truncate -s0 .env"', 'truncate', 'FG-CRED-ENV'],
  ])('shell %s → %s %s', (command, action, rule) => {
    expect(g('Bash', { command })).toEqual({ action, ruleId: rule });
  });

  it.each([
    ['Write', { file_path: '/work/proj/.env.example' }],
    ['Write', { file_path: '/work/proj/package.json' }],
    ['Write', { file_path: '/work/proj/yarn.lock' }],
    ['Write', { file_path: '/work/proj/.github/workflows/ci.yml' }],
    ['Write', { file_path: '/work/proj/src/security/auth.js' }],
    ['Write', { file_path: '/work/proj/migrations/001_init.sql' }],
    ['Write', { file_path: '/work/proj/tests/fixtures/users.fixture.json' }],
    ['Write', { file_path: '/work/proj/.claude/settings.json' }],
    ['Bash', { command: 'npm publish && git push' }],
    ['Bash', { command: 'node scripts/opaque.mjs' }],
    ['Bash', { command: 'echo "rm .env" > notes.md' }],
  ])('allowed: %s %j', (tool, input) => {
    expect(g(tool, input)).toBeNull();
  });

  it('a symlink into .git is judged by its physical target; a new file under a symlinked dir too', () => {
    const proj = tmp();
    fs.mkdirSync(path.join(proj, '.git'));
    fs.writeFileSync(path.join(proj, '.git/config'), '');
    fs.symlinkSync(path.join(proj, '.git/config'), path.join(proj, 'innocent.txt'));
    fs.symlinkSync(path.join(proj, '.git'), path.join(proj, 'gitdir'));
    const ev = (f) => evaluateFileGuard({ tool_name: 'Write', tool_input: { file_path: path.join(proj, f) } }, { projectRoot: proj });
    expect(ev('innocent.txt')?.ruleId).toBe('FG-GIT-INTERNAL');
    expect(ev('gitdir/new-hook')?.ruleId).toBe('FG-GIT-INTERNAL');
    expect(ev('src/ok.js')).toBeNull();
  });

  it('refusal names action, category and rule ID, never file contents; scoped to the one operation', async () => {
    const proj = tmp();
    fs.writeFileSync(path.join(proj, '.env'), 'SECRET_TOKEN=abc123');
    const r = await fileGuard({ projectRoot: proj, env: {}, payload: { tool_name: 'Bash', tool_input: { command: `rm ${path.join(proj, '.env')}` } } });
    const decision = JSON.parse(r.stdout).hookSpecificOutput;
    expect(decision.permissionDecision).toBe('deny');
    expect(decision.permissionDecisionReason).toBe(refusalReason('delete', 'FG-CRED-ENV'));
    expect(r.stdout + r.stderr).not.toMatch(/abc123|SECRET_TOKEN/);
    // No global lock: the next unrelated operation passes.
    const next = await fileGuard({ projectRoot: proj, env: {}, payload: { tool_name: 'Write', tool_input: { file_path: path.join(proj, 'src/a.js') } } });
    expect(next).toEqual({ code: 0, stdout: '', stderr: '' });
  });
});
