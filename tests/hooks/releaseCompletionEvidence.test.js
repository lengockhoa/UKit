import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { recordExecutionReceipt, readExecutionLedger, evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// Release completion (R01-R08, R13): real router + native Bash receipts + real git repo/remote.
// Regression for the field loop "missing operation-verification, release-publication" after a
// finished release: a clean `git status` observation used to overwrite the authoritative
// `git ls-remote` remote-parity proof recorded under the same ledger key.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'skill-router.sh');
const CATALOG = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-catalog.mjs');
const SID = 'rel-sess';
const PROMPT = 'Fix the gate bug in src/a.js, commit, push to origin, tag and run npm publish, then verify the release.';
let tmp; let bare; let state; let n;
const g = (...a) => execFileSync('git', a, { cwd: tmp, encoding: 'utf8' }).trim();
const head = () => g('rev-parse', 'HEAD');

beforeEach(() => {
  n = 0;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-rel-'));
  bare = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bare-'));
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]);
  fs.mkdirSync(path.join(tmp, '.claude', 'ukit', 'index'), { recursive: true });
  fs.mkdirSync(path.join(tmp, '.claude', 'skills'), { recursive: true });
  fs.copyFileSync(CATALOG, path.join(tmp, '.claude', 'ukit', 'index', 'route-catalog.mjs'));
  fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: '@x/pkg', version: '1.0.1' }));
  g('init', '-q', '-b', 'main'); g('config', 'user.email', 'a@b.c'); g('config', 'user.name', 'n');
  fs.appendFileSync(path.join(tmp, '.git', 'info', 'exclude'), '.claude/\n.ukit/\n');
  g('add', '.'); g('commit', '-qm', 'release'); g('remote', 'add', 'origin', bare);
  g('push', '-q', '-u', 'origin', 'main'); g('tag', 'v1.0.1'); g('push', '-q', 'origin', 'v1.0.1');
  execFileSync(HOOK, [], { cwd: tmp, env: { ...process.env, CLAUDE_PROJECT_DIR: tmp, HOME: path.join(tmp, ".home-empty"), USERPROFILE: path.join(tmp, ".home-empty") },
    input: JSON.stringify({ session_id: SID, prompt: PROMPT }), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  state = JSON.parse(fs.readFileSync(path.join(tmp, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
});
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(bare, { recursive: true, force: true }); });

const rec = (tool_name, tool_input, tool_response = {}) => recordExecutionReceipt({ projectRoot: tmp, harness: 'claude',
  payload: { session_id: SID, tool_name, tool_input, tool_response, tool_use_id: `tu-${++n}` } });
const bash = (command, stdout = '', exit_code = 0) => rec('Bash', { command }, { stdout, stderr: '', exit_code });
const gate = async () => evaluateCompletion({ state, ledger: (await readExecutionLedger(tmp, { session_id: SID })) || {}, cwd: tmp });
const edit = () => rec('Edit', { file_path: path.join(tmp, 'src/a.js') });
const remoteLine = (sha = head()) => `${sha}\trefs/heads/main\n`;

async function deliver({ view = '1.0.1\n', publishExit = 0, lsRemote = remoteLine(), status = '' } = {}) {
  await edit();
  await bash('git add -A && git commit -qm x', '', 0);
  await bash('git push origin main', '', 0);
  await bash('npm publish', '+ @x/pkg@1.0.1', publishExit);
  await bash('npm view @x/pkg version', view);
  await bash("git rev-parse HEAD 'v1.0.1^{commit}'", `${head()}\n${head()}\n`);
  await bash('git ls-remote origin refs/heads/main', lsRemote);
  await bash('git status --porcelain', status);
}

describe('release completion evidence', () => {
  it.each([
    'Inspect, fix src/a.js and commit. Chưa release/npm publish.',
    'Inspect, fix src/a.js and commit. Không release/npm publish.',
    'Inspect, fix src/a.js and commit. ĐỪNG release/npm publish.',
    'Inspect, fix src/a.js and commit. Đừng release/npm publish.',
    'Inspect, fix src/a.js and commit. CHƯA release/npm publish.',
    'Inspect, fix src/a.js and commit. KHÔNG release/npm publish.',
    'Inspect, fix src/a.js and commit. Do not release/npm publish.',
    'Sửa gate đang đòi release-publication trái với phạm vi “chưa release/npm publish”. Không release/npm publish.',
  ])('no-release request creates no publication debt: %s', async (prompt) => {
    state = { ...state, routingContext: { ...state.routingContext, lastExplicitUserPromptText: prompt } };
    expect((await gate()).missingEvidence).not.toContain('release-publication');
  });
  it('a new task never inherits prior publication obligations or proof', async () => {
    await deliver();
    const oldLedger = await readExecutionLedger(tmp, { session_id: SID });
    state = { ...state, taskInstanceId: 'next-task', routingContext: { ...state.routingContext,
      lastExplicitUserPromptText: 'Fix src/a.js and commit. Chưa release/npm publish.' },
      routeSummary: { ...state.routeSummary, executionContract: {
        taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'],
      } } };
    const result = evaluateCompletion({ state, ledger: oldLedger, cwd: tmp });
    expect(result.missingEvidence).not.toContain('release-publication');
    expect(result.missingEvidence).toContain('write-evidence');
    expect(result.complete).not.toBe(true);
  });
  it('Vietnamese explicit publication request still requires registry proof', async () => {
    state.routingContext.lastExplicitUserPromptText = 'Sửa src/a.js, commit rồi chạy npm publish.';
    expect((await gate()).missingEvidence).toContain('release-publication');
  });

  it('R01/R07/R11: publish, view, tag, remote and status in separate calls converge to PASS without extra checks', async () => {
    await deliver();
    for (let i = 0; i < 3; i += 1) {
      const r = await gate();
      expect(r).toMatchObject({ continue: false, complete: true });
      expect(r.missingEvidence).toEqual([]);
    }
  });
  it('R02: BLOCK first, then later native receipts flip the next Stop evaluation to PASS', async () => {
    await edit();
    const first = await gate();
    expect(first.continue).toBe(true);
    expect(first.missingEvidence).toEqual(expect.arrayContaining(['operation-verification', 'release-publication']));
    await deliver();
    expect((await gate()).complete).toBe(true);
  });
  it('R03: registry serving another version blocks', async () => {
    await deliver({ view: '1.0.0\n' });
    expect((await gate()).missingEvidence).toContain('release-publication');
  });
  it('R04: failed publish with no registry proof blocks', async () => {
    await edit();
    await bash('npm publish', '', 1);
    const r = await gate();
    expect(r.complete).not.toBe(true);
    expect(r.missingEvidence).toContain('release-publication');
  });
  it('R05: tag pointing at another commit blocks even though the registry serves the version', async () => {
    await deliver();
    fs.writeFileSync(path.join(tmp, 'other.txt'), 'x'); g('add', 'other.txt'); g('commit', '-qm', 'later');
    g('push', '-q', 'origin', 'main');
    await bash('git ls-remote origin refs/heads/main', remoteLine());
    await bash('git status --porcelain', '');
    expect((await gate()).missingEvidence).toContain('release-publication');
  });
  it('R06: remote that diverges from HEAD blocks', async () => {
    await deliver({ lsRemote: remoteLine('0'.repeat(40)) });
    expect((await gate()).missingEvidence).toContain('operation-verification');
  });
  it('R13: a remote sha observed from another repository cannot satisfy this one', async () => {
    await deliver({ lsRemote: remoteLine('1234567890abcdef1234567890abcdef12345678') });
    expect((await gate()).complete).not.toBe(true);
  });
  it('a dirty tree after the remote proof invalidates it', async () => {
    await deliver({ status: ' M src/a.js\n' });
    expect((await gate()).complete).not.toBe(true);
  });
  it('a failed push after the remote proof invalidates it', async () => {
    await deliver();
    expect((await gate()).complete).toBe(true);
    await bash('git push origin main', '', 1);
    await bash('git status --porcelain', '');
    expect((await gate()).complete).not.toBe(true);
  });
  it('R08: compound/masked commands mint no proof; later clean verification still accumulates', async () => {
    await edit();
    await bash('git push origin main; git ls-remote origin refs/heads/main', remoteLine());
    await bash('npm view @x/pkg version | head -1', '1.0.1\n');
    await bash('git status --porcelain; echo done', 'done\n');
    const masked = await gate();
    expect(masked.complete).not.toBe(true);
    expect(masked.missingEvidence).toContain('release-publication');
    await deliver();
    expect((await gate()).complete).toBe(true);
  });
});
