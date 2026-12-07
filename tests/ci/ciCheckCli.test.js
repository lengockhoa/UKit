// End-to-end: the REAL ci-check.mjs CLI against a real local git repo + bare origin and a fake `gh`
// on PATH. Nothing here touches the network or GitHub. Skipped on Windows (fake gh is a shebang script).
import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cloneTree } from '../helpers/fastFixture.js';
import { workflowReferencedPaths } from '../../template_project/.claude/ukit/index/ci-check.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CLI = path.join(root, 'template_project/.claude/ukit/index/ci-check.mjs');
const REAL_WF = fs.readFileSync(path.join(root, '.github/workflows/cross-platform-ci.yml'), 'utf8');
const FAKE_GH = `#!/usr/bin/env node
const fs=require('fs'),path=require('path');
const dir=process.env.GH_FAKE_DIR,a=process.argv.slice(2);
fs.appendFileSync(path.join(dir,'calls.log'),JSON.stringify(a)+'\\n');
const sc=JSON.parse(fs.readFileSync(path.join(dir,'scenario.json'),'utf8'));
const dispatched=fs.existsSync(path.join(dir,'dispatched'));
const out=(o)=>{process.stdout.write(JSON.stringify(o));process.exit(0)};
const j=a.join(' ');
if(j==='auth status')process.exit(sc.auth===false?1:0);
if(a[0]==='repo')out({nameWithOwner:'o/r',isPrivate:true,defaultBranchRef:{name:'main'}});
if(a[0]==='workflow'&&a[1]==='list')out(sc.registered===false?[]:[{name:'cross-platform-ci',path:'.github/workflows/cross-platform-ci.yml',state:'active'}]);
if(a[0]==='workflow'&&a[1]==='run'){fs.writeFileSync(path.join(dir,'dispatched'),'1');process.exit(0)}
if(a[0]==='run'&&a[1]==='list'){const runs=[...(sc.runs||[])];if(dispatched)runs.push({databaseId:900,status:'queued',conclusion:'',headSha:sc.sha,headBranch:sc.branch,event:'workflow_dispatch',createdAt:new Date(Date.now()+(sc.skewMs||0)).toISOString(),url:'https://example.invalid/run/900'});out(runs)}
if(a[0]==='run'&&a[1]==='view'&&a.includes('--log')){process.stdout.write(sc.log||'');process.exit(0)}
if(a[0]==='run'&&a[1]==='view')sc.runView?out(sc.runView):process.exit(1);
process.exit(1);
`;

const git = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8' });
let tmp; let proj; let fakeDir; let env;

// Golden tree for the default workflow: built once with real git (init, commit, push to the bare origin), then cloned
// copy-on-write per case; only the origin URL (an absolute path inside .git/config) is re-pointed.
let goldenTmp = null;
function setup(workflowText = REAL_WF) {
  if (workflowText === REAL_WF) {
    if (!goldenTmp) { const keep = { tmp, proj, fakeDir, env }; goldenTmp = buildTree(workflowText); ({ tmp, proj, fakeDir, env } = keep); }
    tmp = fs.realpathSync(cloneTree(goldenTmp, path.join(fs.realpathSync(os.tmpdir()), `ci-cli-${process.pid}-${Math.random().toString(36).slice(2)}`)));
    proj = path.join(tmp, 'proj'); fakeDir = path.join(tmp, 'fake');
    const origin = path.join(tmp, 'origin.git');
    git(proj, 'remote', 'set-url', 'origin', origin);
    env = { ...process.env, PATH: `${path.join(tmp, 'bin')}${path.delimiter}${process.env.PATH}`, GH_FAKE_DIR: fakeDir, HOME: tmp, USERPROFILE: tmp };
    return JSON.parse(fs.readFileSync(path.join(fakeDir, 'scenario.json'), 'utf8')).sha;
  }
  buildTree(workflowText);
  return JSON.parse(fs.readFileSync(path.join(fakeDir, 'scenario.json'), 'utf8')).sha;
}
function buildTree(workflowText) {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ci-cli-')));
  const origin = path.join(tmp, 'origin.git');
  proj = path.join(tmp, 'proj');
  fakeDir = path.join(tmp, 'fake');
  fs.mkdirSync(fakeDir); fs.mkdirSync(path.join(tmp, 'bin'));
  git(tmp, 'init', '-q', '--bare', origin);
  git(tmp, 'init', '-q', '-b', 'feature/x', proj);
  git(proj, 'config', 'user.email', 't@t'); git(proj, 'config', 'user.name', 't');
  git(proj, 'remote', 'add', 'origin', origin);
  fs.mkdirSync(path.join(proj, '.github/workflows'), { recursive: true });
  fs.writeFileSync(path.join(proj, '.github/workflows/cross-platform-ci.yml'), workflowText);
  for (const p of workflowReferencedPaths(workflowText)) { fs.mkdirSync(path.dirname(path.join(proj, p)), { recursive: true }); fs.writeFileSync(path.join(proj, p), ''); }
  git(proj, 'add', '-A'); git(proj, 'commit', '-qm', 'init'); git(proj, 'push', '-q', 'origin', 'feature/x');
  const sha = git(proj, 'rev-parse', 'HEAD').stdout.trim();
  fs.writeFileSync(path.join(tmp, 'bin/gh'), FAKE_GH, { mode: 0o755 });
  fs.writeFileSync(path.join(fakeDir, 'scenario.json'), JSON.stringify({ sha, branch: 'feature/x' }));
  fs.mkdirSync(path.join(proj, '.ukit/storage'), { recursive: true });
  fs.writeFileSync(path.join(proj, '.ukit/storage/config.json'), JSON.stringify({ ciCheck: { discoverDelayMs: 1, discoverAttempts: 2 } }));
  env = { ...process.env, PATH: `${path.join(tmp, 'bin')}${path.delimiter}${process.env.PATH}`, GH_FAKE_DIR: fakeDir, HOME: tmp, USERPROFILE: tmp };
  return tmp;
}
afterAll(() => { if (goldenTmp) fs.rmSync(goldenTmp, { recursive: true, force: true }); });
const scenario = (patch) => fs.writeFileSync(path.join(fakeDir, 'scenario.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(fakeDir, 'scenario.json'), 'utf8')), ...patch }));
const ghCalls = () => (fs.existsSync(path.join(fakeDir, 'calls.log')) ? fs.readFileSync(path.join(fakeDir, 'calls.log'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const dispatchCount = () => ghCalls().filter((c) => c[0] === 'workflow' && c[1] === 'run').length;
const cli = (args, entry = CLI) => spawnSync(process.execPath, [entry, ...args], { cwd: proj, env, encoding: 'utf8' });
const cliAsync = (args) => new Promise((resolve) => {
  const p = spawn(process.execPath, [CLI, ...args], { cwd: proj, env }); let out = '';
  p.stdout.on('data', (d) => { out += d; }); p.on('close', (code) => resolve({ code, out }));
});
const dead_pid = () => spawnSync(process.execPath, ['-e', '']).pid;
const stateFile = () => path.join(proj, '.ukit/storage/ci-check/state.json');

describe.skipIf(process.platform === 'win32')('ci-check CLI end-to-end (real git, fake gh)', () => {
  beforeEach(() => setup());
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it('E2E-01: --dry-run on a clean repo exits 0, makes no dispatch', () => {
    const r = cli(['--dry-run', '--json']);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(JSON.parse(r.stdout).outcome).toBe('DRY_RUN');
    expect(dispatchCount()).toBe(0);
  });
  it('E2E-02: invoked through a symlinked path the CLI still runs (no silent no-op)', () => {
    const link = path.join(tmp, 'linked-ci-check.mjs');
    fs.symlinkSync(CLI, link);
    const r = cli(['--dry-run', '--json'], link);
    expect(r.stdout.length, `silent no-op, exit ${r.status}`).toBeGreaterThan(0);
    expect(JSON.parse(r.stdout).outcome).toBe('DRY_RUN');
  });
  it('E2E-03: a corrupt state file fails closed instead of forgetting past dispatches', () => {
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true });
    fs.writeFileSync(stateFile(), '{"version":1,"invocations":[{"id":"x"');
    const r = cli(['--explicit', '--json']);
    expect(dispatchCount()).toBe(0);
    expect(JSON.parse(r.stdout).outcome).toBe('BLOCKED');
    expect(r.status).toBe(2);
  });
  it('E2E-04: an invocation interrupted before gh ran does not wedge the project forever', () => {
    const sha = JSON.parse(fs.readFileSync(path.join(fakeDir, 'scenario.json'), 'utf8')).sha;
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true });
    const old = new Date(Date.now() - 3 * 3600 * 1000).toISOString();
    fs.writeFileSync(stateFile(), JSON.stringify({ version: 1, invocations: [{ id: 'ci-old', workflow: 'cross-platform-ci.yml', ref: 'feature/x', sha, status: 'dispatching', runId: null, startedAt: old }] }));
    const st = cli(['status', '--json']);
    expect(dispatchCount()).toBe(0);
    expect(st.status).not.toBe(1);
    const again = cli(['--explicit', '--json']);
    expect(JSON.parse(again.stdout).outcome, again.stdout).toBe('DISPATCHED');
    expect(dispatchCount()).toBe(1);
  });
  it('E2E-05: a stub (single-runner) workflow at the ref is refused, not dispatched', () => {
    fs.rmSync(tmp, { recursive: true, force: true });
    setup(fs.readFileSync(path.join(root, '.github/ci/bootstrap/cross-platform-ci.main-stub.yml'), 'utf8'));
    const r = cli(['--explicit', '--json']);
    expect(dispatchCount()).toBe(0);
    expect(JSON.parse(r.stdout).outcome).toBe('BLOCKED');
    expect(JSON.parse(r.stdout).blockers.join(' ')).toMatch(/stub|matrix|windows|macos/i);
  });
  it('E2E-06: two simultaneous explicit invocations dispatch exactly once', async () => {
    const [a, b] = await Promise.all([cliAsync(['--explicit', '--json']), cliAsync(['--explicit', '--json'])]);
    expect(dispatchCount(), `${a.out}\n${b.out}`).toBe(1);
  });
  it('E2E-07: a GitHub clock skew (runner clock behind local) still finds the dispatched run', () => {
    scenario({ skewMs: -60000 });
    const r = cli(['--explicit', '--json']);
    expect(JSON.parse(r.stdout).runId, r.stdout).toBe(900);
  });
  it('E2E-08: resume picks the run with the recorded SHA, not another run on the same branch', () => {
    const sha = JSON.parse(fs.readFileSync(path.join(fakeDir, 'scenario.json'), 'utf8')).sha;
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true });
    fs.writeFileSync(stateFile(), JSON.stringify({ version: 1, invocations: [{ id: 'ci-1', workflow: 'cross-platform-ci.yml', ref: 'feature/x', sha, status: 'dispatched', runId: null, dispatchedAt: new Date().toISOString(), startedAt: new Date().toISOString() }] }));
    scenario({ runs: [{ databaseId: 777, status: 'in_progress', headSha: 'f'.repeat(40), headBranch: 'feature/x', event: 'workflow_dispatch', createdAt: new Date().toISOString(), url: 'u' }], runView: { databaseId: 777, status: 'in_progress', headSha: 'f'.repeat(40), url: 'u', jobs: [] } });
    const r = cli(['status', '--json']);
    expect(JSON.parse(r.stdout).runId, r.stdout).not.toBe(777);
    expect(dispatchCount()).toBe(0);
  });
  const lockFile = () => path.join(proj, '.ukit/storage/ci-check/dispatch.lock');
  const plantLock = (pid, ageMs) => {
    fs.mkdirSync(path.dirname(lockFile()), { recursive: true });
    fs.writeFileSync(lockFile(), JSON.stringify({ pid, at: Date.now() - ageMs }));
    const t = new Date(Date.now() - ageMs); fs.utimesSync(lockFile(), t, t);
  };
  it('CONC-01: a lock older than 10 min whose owner is still ALIVE is not stolen (no second dispatch)', () => {
    plantLock(process.pid, 11 * 60 * 1000);
    const r = cli(['--explicit', '--json']);
    expect(JSON.parse(r.stdout).blockers.join(' ')).toMatch(/holds the dispatch lock/);
    expect(dispatchCount()).toBe(0);
    expect(fs.existsSync(lockFile())).toBe(true);
  });
  it('CONC-02: a lock whose owner is DEAD is recovered and dispatches exactly once', () => {
    const dead = spawnSync(process.execPath, ['-e', '']); // exited child => its pid is gone
    plantLock(dead.pid, 1000);
    const r = cli(['--explicit', '--json']);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(dispatchCount()).toBe(1);
    expect(fs.existsSync(lockFile())).toBe(false);
  });
  it('CONC-03: crash after dispatch, before run-id capture, then re-run: no second dispatch', () => {
    const sha = JSON.parse(fs.readFileSync(path.join(fakeDir, 'scenario.json'), 'utf8')).sha;
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true });
    fs.writeFileSync(stateFile(), JSON.stringify({ invocations: [{ id: 'ci-1', workflow: 'cross-platform-ci.yml', ref: 'feature/x', sha, status: 'dispatched', runId: null, dispatchedAt: new Date().toISOString(), startedAt: new Date().toISOString() }] }));
    plantLock(dead_pid(), 1000);
    const r = cli(['--explicit', '--json']);
    expect(dispatchCount()).toBe(0);
    expect(JSON.parse(r.stdout).outcome).toBe('BLOCKED');
  });
  it('CONC-04: legacy plain-pid lock file of a live process still blocks', () => {
    fs.mkdirSync(path.dirname(lockFile()), { recursive: true });
    fs.writeFileSync(lockFile(), String(process.pid));
    const r = cli(['--explicit', '--json']);
    expect(dispatchCount()).toBe(0);
    expect(JSON.parse(r.stdout).outcome).toBe('BLOCKED');
  });
  it('E2E-09: explicit dispatch via the real CLI records the run id and a second call is refused', () => {
    const first = JSON.parse(cli(['--explicit', '--json']).stdout);
    expect(first.outcome).toBe('DISPATCHED');
    expect(JSON.parse(fs.readFileSync(stateFile(), 'utf8')).invocations[0].runId).toBe(900);
    const second = cli(['--explicit', '--json']);
    expect(JSON.parse(second.stdout).outcome).toBe('BLOCKED');
    expect(dispatchCount()).toBe(1);
  });
  it('E2E-10: status never dispatches and never pushes (git log of origin unchanged)', () => {
    const before = git(proj, 'ls-remote', 'origin').stdout;
    cli(['status', '--json']); cli(['--dry-run', '--json']);
    expect(dispatchCount()).toBe(0);
    expect(git(proj, 'ls-remote', 'origin').stdout).toBe(before);
  });
  it('E2E-11: all state stays inside the project; the isolated HOME is untouched', () => {
    cli(['--explicit', '--json']);
    const homeEntries = fs.readdirSync(tmp).filter((n) => !['origin.git', 'proj', 'fake', 'bin'].includes(n));
    expect(homeEntries).toEqual([]);
  });
});
