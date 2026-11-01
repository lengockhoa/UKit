import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { recordExecutionReceipt } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { stripLeadingCd, bashOperationReceipt, releaseReceipt } from '../../template_project/.claude/ukit/runtime/cron-operation-adapter.mjs';

// Release completion through the REAL hook chain (skill-router.sh -> record -> completion-gate.sh Stop),
// with the command shapes agents really emit: bare, `cd <repo>; cmd`, `cd <repo> && cmd`, masked compounds.
// Field regression (3.4.40/3.4.41): every Bash call was `cd <repo>; <cmd>`; the `;` was read as masking, so no
// registry/remote/status proof was ever minted and Stop blocked a finished, published release.
const TEMPLATE = path.resolve('template_project/.claude');
const SHIP = 'Fix the bug in src/a.js, run the tests, commit, push to origin main, tag and run npm publish, then verify the release.';
const SID = 'S';
let root; let side; let n = 0;

const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
const env = () => ({ ...process.env, CLAUDE_PROJECT_DIR: root, HOME: path.join(root, '.home-empty'), USERPROFILE: path.join(root, '.home-empty') });
const run = (hook, input) => spawnSync('bash', [path.join(root, '.claude/hooks', hook)], {
  cwd: root, env: env(), input: JSON.stringify(input), encoding: 'utf8', timeout: 60000 });
const route = (prompt) => run('skill-router.sh', { session_id: SID, prompt });
const stop = () => {
  fs.rmSync(path.join(root, '.ukit/storage/cache/stop-coordinator/state.json'), { force: true });
  const out = run('completion-gate.sh', { session_id: SID, hook_event_name: 'Stop', stop_hook_active: false }).stdout.trim();
  return out ? JSON.parse(out) : {};
};
const blocked = (r) => r.decision === 'block';
const rec = (tool_name, tool_input, tool_response = { stdout: '', exit_code: 0 }) =>
  recordExecutionReceipt({ projectRoot: root, payload: { session_id: SID, cwd: root, tool_name, tool_input, tool_response, tool_use_id: `t${++n}` }, harness: 'claude-code' });
const bash = (command, stdout = '', exit_code = 0) => rec('Bash', { command }, { stdout, stderr: '', exit_code });
const head = () => git('rev-parse', 'HEAD');
const line = (sha = head()) => `${sha}\trefs/heads/main\n`;

beforeEach(() => {
  n = 0;
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stoprel-'));
  side = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stoprel-side-'));
  const remote = path.join(side, 'remote.git');
  fs.cpSync(TEMPLATE, path.join(root, '.claude'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/a.js'), 'a\n');
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: '@x/pkg', version: '1.2.3' }));
  fs.writeFileSync(path.join(root, '.gitignore'), '.ukit/\n.claude/\n');
  execFileSync('git', ['init', '-q', '-b', 'main', root]);
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', remote]);
  git('config', 'user.email', 'a@b'); git('config', 'user.name', 'n');
  git('remote', 'add', 'origin', remote);
  git('add', '-A'); git('commit', '-qm', 'init'); git('push', '-q', '-u', 'origin', 'main');
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(side, { recursive: true, force: true }); });

// The release itself happens for real; the receipts are what the harness would have recorded.
const SHA = 'a'.repeat(40);
const PUBLISHED = `npm notice shasum:       ${SHA}\n+ @x/pkg@1.2.3`;
async function ship(pre = '', { view = '1.2.3\n', lsRemote, status = '', tagAtHead = true } = {}) {
  route(SHIP);
  fs.writeFileSync(path.join(root, 'src/a.js'), 'b\n');
  await rec('Edit', { file_path: path.join(root, 'src/a.js') });
  await bash(`${pre}yarn vitest run tests/a`, 'ok');
  git('add', '-A'); git('commit', '-qm', 'fix'); git('push', '-q', 'origin', 'main');
  if (tagAtHead) { git('tag', 'v1.2.3'); git('push', '-q', 'origin', 'v1.2.3'); } else { git('tag', 'v1.2.3', 'HEAD~1'); }
  await bash(`${pre}git add -A && git commit -qm fix`);
  await bash(`${pre}git push origin main`);
  await bash(`${pre}npm publish`, PUBLISHED);
  await bash(`${pre}npm view @x/pkg@1.2.3 dist.shasum`, SHA);
  await bash(`${pre}npm view @x/pkg version`, view);
  await bash(`${pre}git ls-remote origin refs/heads/main`, lsRemote ?? line());
  await bash(`${pre}git status --porcelain`, status);
}

describe('Stop hook: release completion (field command shapes)', () => {
  const shapes = [['bare', ''], ['cd ;', null], ['cd &&', 'and']];
  it.each(shapes)('S01/S06: %s — separate calls converge to ACCEPT, repeated Stop adds no debt', async (_n, kind) => {
    const pre = kind === null ? `cd ${root}; ` : kind === 'and' ? `cd ${root} && ` : '';
    await ship(pre);
    expect(blocked(stop())).toBe(false);
    expect(blocked(stop())).toBe(false);
  });
  it('S09: observations cannot replace native mutations; owned execution plus observations ACCEPTs', async () => {
    route(SHIP);
    fs.writeFileSync(path.join(root, 'src/a.js'), 'b\n');
    await rec('Edit', { file_path: path.join(root, 'src/a.js') });
    expect(blocked(stop())).toBe(true);
    git('add', '-A');
    const committed = git('commit', '-qm', 'fix');
    git('push', '-q', 'origin', 'main'); git('tag', 'v1.2.3');
    const pre = `cd ${root}; `;
    await bash(`${pre}yarn vitest run tests/a`, 'ok');
    await bash(`${pre}npm view @x/pkg version`, '1.2.3\n');
    await bash(`${pre}git ls-remote origin refs/heads/main`, line());
    await bash(`${pre}git status --porcelain`, '');
    expect(blocked(stop())).toBe(true);
    // Registry state alone never proves this task published: owned publish receipt, then observation.
    await bash(`${pre}npm publish`, PUBLISHED);
    await bash(`${pre}npm view @x/pkg@1.2.3 dist.shasum`, SHA);
    await bash(`${pre}npm view @x/pkg version`, '1.2.3\n');
    const pushed = git('push', 'origin', 'main');
    await bash(`${pre}git commit -qm fix`, committed);
    await bash(`${pre}git push origin main`, pushed);
    await bash(`${pre}git ls-remote origin refs/heads/main`, line());
    expect(blocked(stop())).toBe(false);
  });
  it('S03: registry serving another version -> BLOCK', async () => {
    await ship(`cd ${root}; `, { view: '1.2.2\n' });
    expect(blocked(stop())).toBe(true);
  });
  it('S04: remote that diverges from HEAD -> BLOCK', async () => {
    await ship(`cd ${root}; `, { lsRemote: line('0'.repeat(40)) });
    expect(blocked(stop())).toBe(true);
  });
  it('tag that does not dereference to HEAD -> BLOCK', async () => {
    await ship(`cd ${root}; `, { tagAtHead: false });
    expect(blocked(stop())).toBe(true);
  });
  it('dirty tree observed after the proof -> BLOCK', async () => {
    await ship(`cd ${root}; `, { status: ' M src/a.js\n' });
    expect(blocked(stop())).toBe(true);
  });
  it('S07: a masked compound (`; echo`, pipe, `||`) mints no proof, so it never produces a false ACCEPT', async () => {
    route(SHIP);
    fs.writeFileSync(path.join(root, 'src/a.js'), 'b\n');
    await rec('Edit', { file_path: path.join(root, 'src/a.js') });
    git('add', '-A'); git('commit', '-qm', 'fix'); git('push', '-q', 'origin', 'main'); git('tag', 'v1.2.3');
    await bash('yarn vitest run tests/a', 'ok');
    await bash(`cd ${root}; npm view @x/pkg version; echo done`, '1.2.3\ndone\n');
    await bash(`cd ${root}; git ls-remote origin refs/heads/main | cat`, line());
    await bash(`git ls-remote origin refs/heads/main || true`, line());
    await bash(`cd ${root}; git status --porcelain; echo ok`, 'ok\n');
    expect(blocked(stop())).toBe(true);
  });
  it('S10: proof recorded by another session never satisfies this one', async () => {
    await ship(`cd ${root}; `);
    expect(blocked(stop())).toBe(false);
    const other = JSON.stringify({ session_id: 'OTHER', hook_event_name: 'Stop', stop_hook_active: false });
    fs.rmSync(path.join(root, '.ukit/storage/cache/stop-coordinator/state.json'), { force: true });
    run('skill-router.sh', { session_id: 'OTHER', prompt: SHIP });
    const out = run('completion-gate.sh', JSON.parse(other)).stdout.trim();
    expect(out ? JSON.parse(out).decision === 'block' : false).toBe(true);
  });
  it('S08: the hook runs the module shipped in .claude/ukit/runtime (template byte-identical)', () => {
    for (const f of ['cron-operation-adapter.mjs', 'operation-evidence.mjs', 'playbook-execution.mjs', 'execution-ledger.mjs']) {
      expect(fs.readFileSync(path.join(root, '.claude/ukit/runtime', f), 'utf8')).toBe(fs.readFileSync(path.join(TEMPLATE, 'ukit/runtime', f), 'utf8'));
    }
  });
});

describe('Stop hook: ordered `git tag` whose command was masked', () => {
  const TAGGED = 'Fix the bug in src/a.js, run the tests, git commit, git push origin main, git tag v1.2.3 and run npm publish, then verify the release.';
  const prep = async ({ tag }) => {
    route(TAGGED);
    expect(JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8')).routeSummary.executionContract.operationGoal.requiredTargets).toContain('tag');
    fs.writeFileSync(path.join(root, 'src/a.js'), 'b\n');
    await rec('Edit', { file_path: path.join(root, 'src/a.js') });
    await bash(`cd ${root}; yarn vitest run tests/a`, 'ok');
    git('add', '-A'); git('commit', '-qm', 'fix'); git('push', '-q', 'origin', 'main');
    if (tag) { git('tag', '-a', 'v1.2.3', '-m', 'v'); git('push', '-q', 'origin', 'v1.2.3'); }
    // the whole ship chain was one masked command, as agents really send it
    await bash(`cd ${root}; git add -A && git commit -qm fix && git push -q origin main && git tag -a v1.2.3 -m v; echo rc=$?`, 'rc=0\n');
    await bash(`cd ${root}; npm publish`, '+ @x/pkg@1.2.3');
    await bash(`cd ${root}; npm view @x/pkg version`, '1.2.3\n');
    await bash(`cd ${root}; git ls-remote origin refs/heads/main`, line());
    await bash(`cd ${root}; git status --porcelain`, '');
  };
  it('an annotated tag at HEAD never discharges masked native mutations', async () => {
    await prep({ tag: true });
    expect(blocked(stop())).toBe(true);
  });
  it('no tag at HEAD -> BLOCK (a masked command alone proves nothing)', async () => {
    await prep({ tag: false });
    expect(blocked(stop())).toBe(true);
  });
});

describe('Bash receipt shapes', () => {
  const goal = { domain: 'git-integrity', requiredTargets: ['tag'], desiredState: 'verified', completionSemantics: 'execute-and-verify' };
  it('strips exactly one leading cd and nothing else', () => {
    expect(stripLeadingCd('cd /a/b; npm view x version')).toBe('npm view x version');
    expect(stripLeadingCd('cd "/a b" && git status --porcelain')).toBe('git status --porcelain');
    expect(stripLeadingCd('cd /a; cd /b; npm publish')).toBe('cd /b; npm publish');
    expect(stripLeadingCd('npm view x version; echo $?')).toBe('npm view x version; echo $?');
  });
  it('cd-prefixed single command is a checked command; any other ; || | stays masked', () => {
    const view = (c, ok = true) => releaseReceipt(c, { stdout: '1.2.3\n' }, ok);
    expect(view('cd /r; npm view @x/p version')).toMatchObject({ type: 'view', success: true, version: '1.2.3' });
    expect(view('cd /r && npm view @x/p version')).toMatchObject({ success: true });
    expect(view('cd /r; npm view @x/p version; echo ok')).toBeNull();
    expect(view('cd /r; npm view @x/p version | cat')).toBeNull();
    const pub = (c) => releaseReceipt(c, { stdout: '' }, true);
    expect(pub('cd /r; npm publish > /tmp/p.log 2>&1; echo pub=$?')).toMatchObject({ type: 'publish', success: false });
    expect(pub('cd /r; npm publish')).toMatchObject({ type: 'publish', success: true });
    const st = (c, out = '') => bashOperationReceipt(c, { stdout: out }, true, goal, { sessionId: 's', harness: 'h' });
    expect(st('cd /r; git status --porcelain').operation).toMatchObject({ role: 'state', complete: true });
    expect(st('cd /r; git status --porcelain; echo ok', 'ok\n')).toBeNull();
    expect(st('cd /r; git ls-remote origin refs/heads/main', line('a'.repeat(40))).operation.remoteSync.sha).toBe('a'.repeat(40));
  });
});
