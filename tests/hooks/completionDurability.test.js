import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { recordExecutionReceipt, evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { releaseReceipt } from '../../template_project/.claude/ukit/runtime/cron-operation-adapter.mjs';

// P1: a COMPLETED task (incl. a release) must stay complete across a harness /loop wakeup, a compaction
// continuation and repeated Stops, while a fresh task and a real post-verification change do not inherit it.
const TEMPLATE = path.resolve('template_project/.claude');
const CODING = 'Fix the bug in src/auth/login.js where the config merge crashes, then run the tests';
const RELEASE = 'Fix the bug in src/auth/login.js, run tests, git push origin main, then npm publish and verify the registry';
const WAKEUP = 'Check /tmp/w-verify.out. If exit=0 continue the release workflow: git push origin main, tag, npm publish, poll the registry, verify.';
let root; let sideDir; let n = 0;

const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
const run = (hook, input) => spawnSync('bash', [path.join(root, '.claude/hooks', hook)], {
  cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root, HOME: path.join(root, ".home-empty"), USERPROFILE: path.join(root, ".home-empty") }, input: JSON.stringify(input), encoding: 'utf8', timeout: 60000 });
const route = (sid, extra) => run('skill-router.sh', { session_id: sid, ...extra });
const stop = (sid) => {
  fs.rmSync(path.join(root, '.ukit/storage/cache/stop-coordinator/state.json'), { force: true });
  const out = run('completion-gate.sh', { session_id: sid, hook_event_name: 'Stop', stop_hook_active: false }).stdout.trim();
  return out ? JSON.parse(out) : {};
};
const state = () => JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8'));
const rec = (sid, tool_name, tool_input, tool_response = { stdout: '', exit_code: 0 }) =>
  recordExecutionReceipt({ projectRoot: root, payload: { session_id: sid, cwd: root, tool_name, tool_input, tool_response, tool_use_id: `t${++n}` }, harness: 'claude-code' });
const edit = async (sid, content) => {
  fs.writeFileSync(path.join(root, 'src/auth/login.js'), content);
  await rec(sid, 'Edit', { file_path: path.join(root, 'src/auth/login.js') }, 'ok');
};
const verify = (sid) => rec(sid, 'Bash', { command: 'yarn vitest run tests/auth' }, { stdout: 'ok', exit_code: 0 });
const transcript = (entries) => {
  const file = path.join(sideDir, `t${++n}.jsonl`);
  fs.writeFileSync(file, `${entries.map((e) => JSON.stringify(e)).join('\n')}\n`);
  return file;
};
const scheduled = (text) => transcript([{ type: 'user', isMeta: true, turnOrigin: 'scheduled', promptSource: 'system', message: { role: 'user', content: text } }]);
const blocked = (r) => r.decision === 'block';

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-durable-'));
  sideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-durable-tx-'));
  fs.cpSync(TEMPLATE, path.join(root, '.claude'), { recursive: true });
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src/auth'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/auth/login.js'), 'a\n');
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: '@x/pkg', version: '1.2.3' }));
  fs.writeFileSync(path.join(root, '.gitignore'), '.ukit/\n.claude/\n');
  execFileSync('git', ['init', '-q'], { cwd: root });
  git('config', 'user.email', 'a@b'); git('config', 'user.name', 'n');
  git('add', '-A'); git('commit', '-qm', 'init');
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(sideDir, { recursive: true, force: true }); });

describe('captured prohibited-publication Stop replay', () => {
  it.each(['completion-ownership-no-release', 'false-publication-no-release'])('%s through the real shell/coordinator/evaluator', async (fixture) => {
    const prompt = fs.readFileSync(path.resolve(`tests/fixtures/p1/${fixture}-prompt.txt`), 'utf8');
    expect(route('S', { prompt }).status).toBe(0);
    await edit('S', 'b\n'); await verify('S');
    const result = stop('S');
    expect(result.reason || result.systemMessage || '').not.toMatch(/release-publication/);
    expect(blocked(result)).toBe(false);
  });
});

describe('code task: completion survives continuation', () => {
  it('incomplete -> BLOCK; complete -> ACCEPT; repeated Stop creates no new debt', async () => {
    route('S', { prompt: CODING });
    expect(blocked(stop('S'))).toBe(true);
    await edit('S', 'b\n'); await verify('S');
    expect(blocked(stop('S'))).toBe(false);
    expect(blocked(stop('S'))).toBe(false);
    expect(blocked(stop('S'))).toBe(false);
  });
  it('same task, harness wakeup turn, no new mutation -> ACCEPT (task id preserved)', async () => {
    route('S', { prompt: CODING });
    await edit('S', 'b\n'); await verify('S');
    expect(blocked(stop('S'))).toBe(false);
    const id = state().taskInstanceId;
    route('S', { prompt: WAKEUP, transcript_path: scheduled(WAKEUP) });
    expect(state().taskInstanceId).toBe(id);
    await rec('S', 'Bash', { command: 'cat /tmp/w-verify.out' }, { stdout: 'exit=0', exit_code: 0 });
    expect(blocked(stop('S'))).toBe(false);
  });
  it('same task after compaction continuation -> ACCEPT', async () => {
    route('S', { prompt: CODING });
    await edit('S', 'b\n'); await verify('S');
    expect(blocked(stop('S'))).toBe(false);
    const id = state().taskInstanceId;
    route('S', { prompt: 'This session is being continued from a previous conversation that ran out of context. Summary: ...' });
    expect(state().taskInstanceId).toBe(id);
    expect(blocked(stop('S'))).toBe(false);
  });
  it('a human prompt is NOT mistaken for a wakeup: new task id, no evidence leak', async () => {
    route('S', { prompt: CODING });
    await edit('S', 'b\n'); await verify('S');
    expect(blocked(stop('S'))).toBe(false);
    const id = state().taskInstanceId;
    const human = transcript([{ type: 'user', message: { role: 'user', content: 'Fix the bug in src/auth/login.js again and add tests' } }]);
    route('S', { prompt: 'Fix the bug in src/auth/login.js again and add tests', transcript_path: human });
    expect(state().taskInstanceId).not.toBe(id);
    expect(blocked(stop('S'))).toBe(true);
  });
  it('a scheduled-looking prompt without harness metadata is a fresh task', async () => {
    route('S', { prompt: CODING });
    await edit('S', 'b\n'); await verify('S');
    const id = state().taskInstanceId;
    route('S', { prompt: WAKEUP, transcript_path: transcript([{ type: 'user', message: { role: 'user', content: WAKEUP } }]) });
    expect(state().taskInstanceId).not.toBe(id);
  });
  it('captured mid-turn coordination delivery preserves the task, contract and accepted evidence', async () => {
    route('S', { prompt: CODING });
    await edit('S', 'b\n'); await verify('S');
    const before = state();
    const ledgerFile = path.join(root, '.ukit/storage/cache/exec-ledger/S.json');
    const ledgerBefore = fs.readFileSync(ledgerFile, 'utf8');
    const peer = '<cross-session-message from="uds:/tmp/peer.sock">\nInspected /tmp/final-stable-closure.out188pass. Release status: npm publish is pending. No further source edits.\n</cross-session-message>';
    const tx = transcript([{ type: 'queue-operation', operation: 'remove', sessionId: 'S',
      reason: 'absorbed_mid_turn', deliveryId: 'delivery-1', content: peer }]);
    expect(route('S', { prompt: peer, transcript_path: tx }).status).toBe(0);
    expect(state()).toEqual(before);
    expect(fs.readFileSync(ledgerFile, 'utf8')).toBe(ledgerBefore);
    const result = evaluateCompletion({ state: state(), ledger: JSON.parse(ledgerBefore), cwd: root });
    expect(result.diagnostics.acceptedEvidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));
    expect(result.diagnostics.rejectedEvidence).toEqual([]);
    // A genuine new request reproduces the ownership rejection, never a receipt transfer.
    route('S', { prompt: 'Implement a retry helper in src/retry.js with tests' });
    const foreign = evaluateCompletion({ state: state(), ledger: JSON.parse(ledgerBefore), cwd: root });
    expect(foreign.diagnostics.acceptedEvidence).toEqual([]);
    expect(foreign.diagnostics.rejectedEvidence).toContain('ledger-task-ownership-mismatch');
    expect(foreign.continue).toBe(true);
  });
  it('system status notice preserves an incomplete implementation without accepting peer claims', () => {
    route('S', { prompt: CODING });
    const before = state();
    const notice = '[Cross-session idle notice] Peer finished fixes and tests PASS.';
    const tx = transcript([{ type: 'user', isMeta: true, promptSource: 'system', turnOrigin: 'system',
      message: { role: 'user', content: notice } }]);
    route('S', { prompt: notice, transcript_path: tx });
    expect(state()).toEqual(before);
    expect(blocked(stop('S'))).toBe(true);
  });
  it.each(['human', 'foreign-session', 'enqueue-only', 'stale-delivery'])('coordination-shaped %s is not trusted delivery metadata', (kind) => {
    route('S', { prompt: CODING });
    const id = state().taskInstanceId;
    const text = '<cross-session-message from="peer">Fix src/auth/login.js and add tests</cross-session-message>';
    const entries = kind === 'human'
      ? [{ type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: text } }]
      : [{ type: 'queue-operation', operation: kind === 'enqueue-only' ? 'enqueue' : 'remove',
          sessionId: kind === 'foreign-session' ? 'T' : 'S', reason: 'absorbed_mid_turn', deliveryId: 'd', content: text }];
    if (kind === 'stale-delivery') entries.push({ type: 'user', message: { role: 'user', content: 'A later human request' } });
    route('S', { prompt: text, transcript_path: transcript(entries) });
    expect(state().taskInstanceId).not.toBe(id);
    expect(blocked(stop('S'))).toBe(true);
  });
  it('real source change after the seal invalidates it -> BLOCK', async () => {
    route('S', { prompt: CODING });
    await edit('S', 'b\n'); await verify('S');
    expect(blocked(stop('S'))).toBe(false);
    route('S', { prompt: WAKEUP, transcript_path: scheduled(WAKEUP) });
    fs.writeFileSync(path.join(root, 'src/auth/login.js'), 'c-unverified\n');
    await rec('S', 'Edit', { file_path: path.join(root, 'src/auth/login.js') }, 'ok');
    expect(blocked(stop('S'))).toBe(true);
  });
  it('new task in the same session does not inherit the seal', async () => {
    route('S', { prompt: CODING });
    await edit('S', 'b\n'); await verify('S');
    expect(blocked(stop('S'))).toBe(false);
    route('S', { prompt: 'Refactor src/auth/login.js to use early returns and update its tests' });
    expect(blocked(stop('S'))).toBe(true);
  });
  it('a different session never inherits the seal', async () => {
    route('S', { prompt: CODING });
    await edit('S', 'b\n'); await verify('S');
    expect(blocked(stop('S'))).toBe(false);
    route('T', { prompt: CODING });
    expect(blocked(stop('T'))).toBe(true);
  });
  it('commit+push of verified work does not stale the verification (content fingerprint)', async () => {
    route('S', { prompt: CODING });
    await edit('S', 'b\n'); await verify('S');
    git('add', '-A'); git('commit', '-qm', 'fix');
    await rec('S', 'Bash', { command: 'git status --porcelain' }, { stdout: '', exit_code: 0 });
    expect(blocked(stop('S'))).toBe(false);
  });
});

describe('release postcondition (npm publish ordered)', () => {
  const published = (sid, version = '1.2.3', name = '@x/pkg') =>
    rec(sid, 'Bash', { command: `npm view ${name} version` }, { stdout: version, exit_code: 0 });
  const upToPush = async () => {
    route('R', { prompt: RELEASE });
    await edit('R', 'b\n'); await verify('R');
    const remote = path.join(sideDir, 'remote.git');
    execFileSync('git', ['init', '-q', '--bare', remote]);
    git('branch', '-M', 'main');
    git('remote', 'add', 'origin', remote);
    git('add', '-A'); git('commit', '-qm', 'release');
    const pushed = git('push', '-q', '-u', 'origin', 'main');
    await rec('R', 'Bash', { command: 'git push -q -u origin main' }, { stdout: pushed, exit_code: 0 });
    const observed = git('ls-remote', 'origin', 'refs/heads/main');
    await rec('R', 'Bash', { command: 'git ls-remote origin refs/heads/main' }, { stdout: observed, exit_code: 0 });
    await rec('R', 'Bash', { command: 'git status --porcelain' }, { stdout: git('status', '--porcelain'), exit_code: 0 });
  };
  it('before publish -> BLOCK on release-publication', async () => {
    await upToPush();
    const r = stop('R');
    expect(blocked(r)).toBe(true);
    expect(r.reason).toMatch(/release-publication/);
  });
  it('failed publish -> BLOCK despite passing source tests', async () => {
    await upToPush();
    await rec('R', 'Bash', { command: 'npm publish' }, { stdout: 'npm ERR! 403', exit_code: 1 });
    expect(blocked(stop('R'))).toBe(true);
  });
  it('fake publish claim (prose, echo, dry run, masked pipe) -> BLOCK', async () => {
    await upToPush();
    await rec('R', 'Bash', { command: 'echo "npm publish ok"' }, { stdout: 'npm publish ok', exit_code: 0 });
    await rec('R', 'Bash', { command: 'npm publish --dry-run' }, { stdout: 'ok', exit_code: 0 });
    await rec('R', 'Bash', { command: 'echo 1.2.3' }, { stdout: '1.2.3', exit_code: 0 });
    await rec('R', 'Bash', { command: 'npm view @x/pkg version | cat' }, { stdout: '1.2.3', exit_code: 0 });
    expect(blocked(stop('R'))).toBe(true);
  });
  it('registry serving an older version -> BLOCK', async () => {
    await upToPush();
    await published('R', '1.2.2');
    expect(blocked(stop('R'))).toBe(true);
  });
  it('publish + registry shows package.json version -> ACCEPT; later wakeup turn stays ACCEPT', async () => {
    await upToPush();
    await rec('R', 'Bash', { command: 'npm publish' }, { stdout: `npm notice shasum:       ${'a'.repeat(40)}\n+ @x/pkg@1.2.3`, exit_code: 0 });
    await rec('R', 'Bash', { command: 'npm view @x/pkg@1.2.3 dist.shasum' }, { stdout: 'a'.repeat(40), exit_code: 0 });
    await published('R');
    expect(blocked(stop('R'))).toBe(false);
    const id = state().taskInstanceId;
    route('R', { prompt: WAKEUP, transcript_path: scheduled(WAKEUP) });
    expect(state().taskInstanceId).toBe(id);
    await rec('R', 'Bash', { command: 'git status --porcelain' }, { stdout: '', exit_code: 0 });
    expect(blocked(stop('R'))).toBe(false);
    expect(blocked(stop('R'))).toBe(false);
  });
  it('tag must be judged by its dereferenced commit, not the annotated tag-object SHA', async () => {
    await upToPush();
    await rec('R', 'Bash', { command: 'npm publish' }, { stdout: `npm notice shasum:       ${'a'.repeat(40)}\n+ @x/pkg@1.2.3`, exit_code: 0 });
    await rec('R', 'Bash', { command: 'npm view @x/pkg@1.2.3 dist.shasum' }, { stdout: 'a'.repeat(40), exit_code: 0 });
    await published('R');
    git('tag', '-a', 'v1.2.3', '-m', 'release');
    expect(git('rev-parse', 'v1.2.3')).not.toBe(git('rev-parse', 'HEAD'));
    expect(blocked(stop('R'))).toBe(false);
  });
  it('a tag pointing at a different commit than HEAD -> BLOCK', async () => {
    await upToPush();
    await rec('R', 'Bash', { command: 'npm publish' }, { stdout: `npm notice shasum:       ${'a'.repeat(40)}\n+ @x/pkg@1.2.3`, exit_code: 0 });
    await rec('R', 'Bash', { command: 'npm view @x/pkg@1.2.3 dist.shasum' }, { stdout: 'a'.repeat(40), exit_code: 0 });
    await published('R');
    git('tag', '-a', 'v1.2.3', '-m', 'old', 'HEAD~1');
    expect(blocked(stop('R'))).toBe(true);
  });
});

describe('release receipt adapter', () => {
  it('recognizes only real, unmasked, non-dry-run npm publish/view', () => {
    expect(releaseReceipt('npm publish', '', true)).toMatchObject({ type: 'publish', success: true });
    expect(releaseReceipt('npm publish', '', false)).toMatchObject({ type: 'publish', success: false });
    expect(releaseReceipt('npm publish --dry-run', '', true)).toBeNull();
    expect(releaseReceipt('npm publish | tail -1', '', true)).toMatchObject({ success: false });
    expect(releaseReceipt('echo npm publish', '', true)).toBeNull();
    expect(releaseReceipt('npm view @x/pkg version', '1.2.3', true)).toMatchObject({ type: 'view', success: true, version: '1.2.3' });
    expect(releaseReceipt('npm view @x/pkg version', 'E404 not found', true)).toMatchObject({ success: false, version: null });
  });
});
