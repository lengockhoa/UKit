import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { recordExecutionReceipt } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// P1 closure, through the REAL hook chain (skill-router.sh -> record -> completion-gate.sh):
//  (1) an explicit mutation order must always route a contract (a stray consult-shaped phrase such as
//      "có phải …?" in a long prompt must not turn it informational), and read-only asks stay unblocked;
//  (2) every required Git mutation needs successful native exit proof, followed by authoritative
//      remote parity with live HEAD and a clean tree. Masked/failed exits require a successful retry.
const TEMPLATE = path.resolve('template_project/.claude');
const CODING = 'Fix the bug in src/auth/login.js where the config merge crashes, then run the tests';
const MIRROR = `${CODING}. Ưu tiên kiểm tra đây có phải vấn đề installed mirror hay không.`;
const SHOULD_I = `${CODING}. Should I also bump the version?`;
const SHIP = 'Fix the bug in src/auth/login.js, run the tests, then git commit and git push origin main';
let root; let side; let remote; let n = 0;

const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
const run = (hook, input, env = {}) => spawnSync(hook.endsWith('.mjs') ? 'node' : 'bash', hook.endsWith('.mjs')
  ? [path.join(root, '.claude/ukit/runtime/hook-chain-runner.mjs'), '--emit-verdict', '-', `${path.join(root, '.claude/hooks', hook)}:8`]
  : [path.join(root, '.claude/hooks', hook)], {
  cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root, HOME: path.join(root, ".home-empty"), USERPROFILE: path.join(root, ".home-empty"), ...env }, input: JSON.stringify(input), encoding: 'utf8', timeout: 60000 });
const route = (sid, extra) => run('skill-router.sh', { session_id: sid, ...extra });
const stop = (sid) => {
  fs.rmSync(path.join(root, '.ukit/storage/cache/stop-coordinator/state.json'), { force: true });
  const out = run('completion-gate.sh', { session_id: sid, hook_event_name: 'Stop', stop_hook_active: false }).stdout.trim();
  return out ? JSON.parse(out) : {};
};
const statePath = () => path.join(root, '.claude/ukit/skill-router-state.json');
const state = () => JSON.parse(fs.readFileSync(statePath(), 'utf8'));
const rec = (sid, tool_name, tool_input, tool_response = { stdout: '', exit_code: 0 }) =>
  recordExecutionReceipt({ projectRoot: root, payload: { session_id: sid, cwd: root, tool_name, tool_input, tool_response, tool_use_id: `t${++n}` }, harness: 'claude-code' });
const edit = async (sid, content = 'b\n') => {
  fs.writeFileSync(path.join(root, 'src/auth/login.js'), content);
  await rec(sid, 'Edit', { file_path: path.join(root, 'src/auth/login.js') }, 'ok');
};
const verify = (sid) => rec(sid, 'Bash', { command: 'yarn vitest run tests/auth' }, { stdout: 'ok', exit_code: 0 });
const blocked = (r) => r.decision === 'block';
const lsRemote = (name = 'origin', ref = 'refs/heads/main') => {
  const stdout = execFileSync('git', ['ls-remote', name, ref], { cwd: root, encoding: 'utf8' });
  return { command: `git ls-remote ${name} ${ref}`, stdout };
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-closure-'));
  side = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-closure-side-'));
  remote = path.join(side, 'remote.git');
  fs.cpSync(TEMPLATE, path.join(root, '.claude'), { recursive: true });
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src/auth'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/auth/login.js'), 'a\n');
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: '@x/pkg', version: '1.2.3' }));
  fs.writeFileSync(path.join(root, '.gitignore'), '.ukit/\n.claude/\n');
  execFileSync('git', ['init', '-q', '-b', 'main', root]);
  execFileSync('git', ['init', '-q', '--bare', remote]);
  git('config', 'user.email', 'a@b'); git('config', 'user.name', 'n');
  git('remote', 'add', 'origin', remote);
  git('add', '-A'); git('commit', '-qm', 'init');
  git('push', '-q', '-u', 'origin', 'main');
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(side, { recursive: true, force: true }); });

describe('issue 1: intent and task ownership', () => {
  it.each([['"có phải" inside a long mutation order', MIRROR], ['"Should I …?" side question after an order', SHOULD_I]])(
    '%s still routes a contract (not informational) and is gated', async (_n, prompt) => {
      route('S', { prompt });
      expect(state().routeSummary?.executionContract?.taskKind).toBeTruthy();
      expect(blocked(stop('S'))).toBe(true);
      await edit('S'); await verify('S');
      expect(blocked(stop('S'))).toBe(false);
      expect(blocked(stop('S'))).toBe(false);
    });
  it.each([
    'Có phải hook này chạy sai không?',
    'How does the completion gate pick a contract?',
    'Should I fix src/auth/login.js?',
    'Giải thích giúp tôi vì sao Stop hook báo thiếu bằng chứng, có phải do mirror không?',
  ])('read-only ask %j never demands write evidence', (prompt) => {
    route('S', { prompt });
    expect(blocked(stop('S'))).toBe(false);
  });
  it('an explicit mutation order with NO routable contract fails safely (loud, never an accept, never sealed)', () => {
    route('S', { prompt: CODING });
    const s = state(); delete s.routeSummary; delete s.requestKey;
    fs.writeFileSync(statePath(), JSON.stringify(s));
    const r = stop('S');
    expect(blocked(r)).toBe(false);
    expect(r.systemMessage).toMatch(/nothing was verified/);
    expect(stop('S').systemMessage).toMatch(/nothing was verified/);
    expect(fs.existsSync(path.join(root, '.ukit/storage/cache/exec-ledger-seals/S.json'))).toBe(false);
  });
  it('compaction continuation keeps task identity and evidence; a new task does not inherit', async () => {
    route('S', { prompt: MIRROR });
    await edit('S'); await verify('S');
    expect(blocked(stop('S'))).toBe(false);
    const id = state().taskInstanceId;
    route('S', { prompt: 'This session is being continued from a previous conversation that ran out of context. Summary: ...' });
    expect(state().taskInstanceId).toBe(id);
    expect(blocked(stop('S'))).toBe(false);
    route('S', { prompt: 'Refactor src/auth/login.js to use early returns and update its tests' });
    expect(blocked(stop('S'))).toBe(true);
  });
});

describe('background verification through the real hooks', () => {
  it.each([
    ['yarn test; true', 1, true],
    ['yarn test', 0, false],
  ])('evaluates background command %s using native exit proof', (command, runnerExit, shouldBlock) => {
    route('S', { prompt: CODING });
    fs.writeFileSync(path.join(root, 'src/auth/login.js'), 'b\n');
    run('record-execution.mjs', { session_id: 'S', hook_event_name: 'PostToolUse', tool_name: 'Edit',
      tool_input: { file_path: path.join(root, 'src/auth/login.js') }, tool_response: 'ok', tool_use_id: 'edit-bg' });
    const bin = path.join(side, 'bin'); fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'yarn'), `#!/bin/sh\nexit ${runnerExit}\n`, { mode: 0o755 });
    const processResult = spawnSync('bash', ['-c', command], { cwd: root, encoding: 'utf8', env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` } });
    expect(processResult.status).toBe(0);
    const transcript = path.join(side, 'transcript.jsonl');
    fs.writeFileSync(transcript, `${JSON.stringify({ type: 'queue-operation', operation: 'enqueue', content: '<task-notification> <task-id>bg1</task-id> <status>completed</status> <summary>completed (exit code 0)</summary> </task-notification>' })}\n`);
    // The host notification and launch payload are controlled fixtures, not live-host certification.
    run('record-execution.mjs', { session_id: 'S', transcript_path: transcript, hook_event_name: 'PostToolUse', tool_name: 'Bash',
      tool_input: { command, run_in_background: true }, tool_response: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bg1' }, tool_use_id: 'launch-bg' });
    const tasks = path.join(side, 'tasks'); fs.mkdirSync(tasks);
    const output = path.join(tasks, 'bg1.output'); fs.writeFileSync(output, `${processResult.stdout}\n[exited with code 0]\n`);
    run('record-execution.mjs', { session_id: 'S', transcript_path: transcript, hook_event_name: 'PostToolUse', tool_name: 'Read',
      tool_input: { file_path: output }, tool_response: { file: { content: fs.readFileSync(output, 'utf8') } }, tool_use_id: 'read-bg' });
    expect(blocked(stop('S'))).toBe(shouldBlock);
  });
});

describe('issue 3: Git-only native proof without source edits', () => {
  it.each([{}, { stdout: '' }])('missing native exit never proves commit execution: %j', async (response) => {
    route('G', { prompt: 'Commit the documentation' });
    await rec('G', 'Bash', { command: 'git commit -m docs' }, response);
    await rec('G', 'Bash', { command: 'git diff --check' }, { stdout: '', exit_code: 0 });
    expect(blocked(stop('G'))).toBe(true);
  });
  it('missing native observation exit cannot verify a successful commit', async () => {
    route('G', { prompt: 'Commit the documentation' });
    await rec('G', 'Bash', { command: 'git commit -m docs' }, { stdout: '', exit_code: 0 });
    await rec('G', 'Bash', { command: 'git diff --check' }, { stdout: '' });
    expect(blocked(stop('G'))).toBe(true);
    await rec('G', 'Bash', { command: 'git diff --check' }, { stdout: '', exit_code: 0 });
    expect(blocked(stop('G'))).toBe(false);
  });
  it.each([
    ['claude-code', 'untracked'], ['codex', 'untracked'], ['omp', 'untracked'],
    ['claude-code', 'tracked'], ['claude-code', 'staged'],
  ])('history-only publication distinguishes %s / %s drift through the real gate', async (harness, drift) => {
    const native = async (command, args) => {
      const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(0);
      await recordExecutionReceipt({ projectRoot: root, harness, payload: {
        session_id: 'G', cwd: root, tool_name: 'Bash', tool_input: { command },
        tool_response: { stdout: result.stdout, stderr: result.stderr, exit_code: result.status }, tool_use_id: `t${++n}`,
      } });
    };
    route('G', { prompt: 'Commit changes and push' });
    fs.writeFileSync(path.join(root, 'docs', 'note.md'), 'n\n');
    git('add', '-A');
    await native('git commit -qm "docs update"', ['commit', '-qm', 'docs update']);
    await native('git push -q origin main', ['push', '-q', 'origin', 'main']);
    await native('git ls-remote origin refs/heads/main', ['ls-remote', 'origin', 'refs/heads/main']);
    fs.writeFileSync(path.join(root, drift === 'untracked' ? 'scratch.md' : 'docs/note.md'), 'later\n');
    if (drift === 'staged') git('add', 'docs/note.md');
    await native('git status --porcelain', ['status', '--porcelain']);
    expect(blocked(stop('G'))).toBe(drift !== 'untracked');
    if (drift === 'untracked') expect(blocked(stop('G'))).toBe(false);
  });
  it('bare commit/push routes an operation and closes after real Git publication', async () => {
    route('G', { prompt: 'Commit changes and push' });
    expect(state().routeSummary.executionContract.operationGoal.domain).toBe('git-integrity');
    fs.writeFileSync(path.join(root, 'docs', 'note.md'), 'n\n');
    git('add', '-A');
    const committed = git('commit', '-qm', 'docs update');
    await rec('G', 'Bash', { command: 'git commit -qm "docs update"' }, { stdout: committed, exit_code: 0 });
    const pushed = git('push', '-q', 'origin', 'main');
    await rec('G', 'Bash', { command: 'git push -q origin main' }, { stdout: pushed, exit_code: 0 });
    const observed = lsRemote();
    await rec('G', 'Bash', { command: observed.command }, { stdout: observed.stdout, exit_code: 0 });
    expect(blocked(stop('G'))).toBe(false);
  });
});

describe('issue 2: masked commit/push needs authoritative remote proof', () => {
  const MASKED_PUSH = { command: 'git push origin main; echo done', stdout: 'done', exit_code: 0 };
  const shipped = async (sid = 'S', { push = true, masked = false } = {}) => {
    route(sid, { prompt: SHIP });
    expect(state().routeSummary.executionContract.operationGoal.domain).toBe('git-integrity');
    await edit(sid); await verify(sid);
    git('add', '-A'); git('commit', '-qm', 'fix');
    await rec(sid, 'Bash', { command: 'git commit -qm fix' }, { stdout: '', exit_code: 0 });
    if (push) git('push', '-q', 'origin', 'main');
    await rec(sid, 'Bash', { command: masked ? MASKED_PUSH.command : 'git push origin main' },
      { stdout: masked ? MASKED_PUSH.stdout : '', exit_code: 0 });
  };
  const observe = async (sid, cmd) => rec(sid, 'Bash', { command: cmd.command }, { stdout: cmd.stdout, exit_code: 0 });

  it('masked push remains blocked even with matching remote until an unmasked successful retry', async () => {
    await shipped('S', { masked: true });
    expect(blocked(stop('S'))).toBe(true);
    await observe('S', lsRemote());
    expect(blocked(stop('S'))).toBe(true);
    const stdout = git('push', 'origin', 'main');
    await rec('S', 'Bash', { command: 'git push origin main' }, { stdout, exit_code: 0 });
    await observe('S', lsRemote());
    expect(blocked(stop('S'))).toBe(false);
  });
  it('real push + standalone ls-remote equal to HEAD + clean tree -> ACCEPT; repeated Stop adds no debt', async () => {
    await shipped();
    await observe('S', lsRemote());
    expect(blocked(stop('S'))).toBe(false);
    expect(blocked(stop('S'))).toBe(false);
    const id = state().taskInstanceId;
    route('S', { prompt: 'This session is being continued from a previous conversation that ran out of context. Summary: ...' });
    expect(state().taskInstanceId).toBe(id);
    expect(blocked(stop('S'))).toBe(false);
  });
  it('clean `git status -sb` alone is NOT remote proof -> BLOCK', async () => {
    await shipped();
    await observe('S', { command: 'git status -sb', stdout: execFileSync('git', ['status', '-sb'], { cwd: root, encoding: 'utf8' }) });
    expect(blocked(stop('S'))).toBe(true);
  });
  it('clean status but remote actually behind (never pushed) -> BLOCK', async () => {
    await shipped('S', { push: false });
    await observe('S', lsRemote());
    expect(blocked(stop('S'))).toBe(true);
  });
  it('clean status with a STALE tracking ref (remote rewound behind our back) -> BLOCK', async () => {
    await shipped();
    const old = execFileSync('git', ['rev-parse', 'HEAD~1'], { cwd: root, encoding: 'utf8' }).trim();
    execFileSync('git', ['--git-dir', remote, 'update-ref', 'refs/heads/main', old]);
    expect(git('status', '-sb')).toMatch(/^## main\.\.\.origin\/main$/m);
    await observe('S', { command: 'git status -sb', stdout: `${git('status', '-sb')}\n` });
    expect(blocked(stop('S'))).toBe(true);
    await observe('S', lsRemote());
    expect(blocked(stop('S'))).toBe(true);
  });
  it('remote matches HEAD but the intended change was never committed -> BLOCK', async () => {
    route('S', { prompt: SHIP });
    await edit('S'); await verify('S');
    await rec('S', 'Bash', { command: MASKED_PUSH.command }, { stdout: MASKED_PUSH.stdout, exit_code: 0 });
    await observe('S', lsRemote());
    expect(git('status', '--porcelain')).not.toBe('');
    expect(blocked(stop('S'))).toBe(true);
  });
  it('a later uncommitted edit after the remote observation -> BLOCK', async () => {
    await shipped();
    await observe('S', lsRemote());
    expect(blocked(stop('S'))).toBe(false);
    fs.writeFileSync(path.join(root, 'src/auth/login.js'), 'post-ship-unverified\n');
    await rec('S', 'Edit', { file_path: path.join(root, 'src/auth/login.js') }, 'ok');
    expect(blocked(stop('S'))).toBe(true);
  });
  it('an unreadable gate-time Git status cannot prove a clean tree', async () => {
    await shipped();
    const observation = lsRemote();
    await rec('S', 'Bash', { command: observation.command }, { stdout: observation.stdout, exit_code: 0 });
    const bin = path.join(side, 'bin');
    fs.mkdirSync(bin);
    const actualGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh\nif [ "$1" = status ]; then exit 128; fi\nexec '${actualGit.replace(/'/g, "'\\''")}' "$@"\n`, { mode: 0o755 });
    const result = run('completion-gate.sh', { session_id: 'S', hook_event_name: 'Stop', stop_hook_active: false }, {
      PATH: `${bin}${path.delimiter}${process.env.PATH}`,
    });
    expect(blocked(JSON.parse(result.stdout.trim()))).toBe(true);
  });
  it('wrong repo (not the branch tracking remote) -> BLOCK', async () => {
    await shipped();
    const other = path.join(side, 'other.git');
    execFileSync('git', ['init', '-q', '--bare', other]);
    git('remote', 'add', 'other', other);
    git('push', '-q', 'other', 'main');
    await observe('S', lsRemote('other'));
    expect(blocked(stop('S'))).toBe(true);
  });
  it('wrong branch observed -> BLOCK', async () => {
    await shipped();
    git('push', '-q', 'origin', 'main:dev');
    await observe('S', lsRemote('origin', 'refs/heads/dev'));
    expect(blocked(stop('S'))).toBe(true);
  });
  it('piped / failed / forged ls-remote is never trusted -> BLOCK', async () => {
    await shipped();
    const real = lsRemote();
    await rec('S', 'Bash', { command: `${real.command} | cat` }, { stdout: real.stdout, exit_code: 0 });
    await rec('S', 'Bash', { command: `echo "${real.stdout.trim()}"` }, { stdout: real.stdout, exit_code: 0 });
    await rec('S', 'Bash', { command: real.command }, { stdout: real.stdout, exit_code: 1 });
    expect(blocked(stop('S'))).toBe(true);
  });
  it('an unrelated compound/masked command never erases valid remote proof (full sequence)', async () => {
    await shipped();
    expect(blocked(stop('S'))).toBe(true);                       // 1. masked ship alone
    await observe('S', lsRemote());
    expect(blocked(stop('S'))).toBe(false);                      // 2. standalone remote parity
    const head = git('rev-parse', 'HEAD');
    await rec('S', 'Bash', { command: 'git rev-parse HEAD && git status --porcelain && npm view @x/pkg version' }, { stdout: `${head}\n1.2.3\n`, exit_code: 0 });
    await rec('S', 'Bash', { command: 'git status --porcelain; echo done' }, { stdout: ' M x\ndone\n', exit_code: 0 });
    expect(blocked(stop('S'))).toBe(false);                      // 3. not erased
    expect(blocked(stop('S'))).toBe(false);                      // 7. stable
    // 4. actual remote divergence is still caught at the gate
    const old = git('rev-parse', 'HEAD~1');
    execFileSync('git', ['--git-dir', remote, 'update-ref', 'refs/heads/main', old]);
    await observe('S', lsRemote());
    expect(blocked(stop('S'))).toBe(true);
  }, 20_000); // ~6 spawned stop-hook/git runs: measured 3.8-5.1s on pristine HEAD too, so the 5s default has no headroom under load
  it('a standalone dirty `git status --porcelain` is a real conflicting state and invalidates earlier success', async () => {
    await shipped();
    await observe('S', lsRemote());
    expect(blocked(stop('S'))).toBe(false);
    fs.writeFileSync(path.join(root, 'stray.txt'), 'x');
    await rec('S', 'Bash', { command: 'git status --porcelain' }, { stdout: '?? stray.txt\n', exit_code: 0 });
    expect(blocked(stop('S'))).toBe(true);
  });
  it('a new mutation after remote verification -> BLOCK until re-verified', async () => {
    await shipped();
    await observe('S', lsRemote());
    expect(blocked(stop('S'))).toBe(false);
    await rec('S', 'Bash', { command: 'git push origin main' }, { stdout: 'Everything up-to-date', exit_code: 0 });
    expect(blocked(stop('S'))).toBe(true);
    await observe('S', lsRemote());
    expect(blocked(stop('S'))).toBe(false);
  });
  it('another task / session never inherits the proof', async () => {
    await shipped();
    await observe('S', lsRemote());
    expect(blocked(stop('S'))).toBe(false);
    route('T', { prompt: SHIP });
    expect(blocked(stop('T'))).toBe(true);
    route('S', { prompt: 'Refactor src/auth/login.js to use early returns and update its tests' });
    expect(blocked(stop('S'))).toBe(true);
  });
});
