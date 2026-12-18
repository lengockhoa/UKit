import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { recordExecutionReceipt, readExecutionLedger, evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// R3 — evidence integrity of the R2 git/deploy operation receipts. Every case is a way a
// receipt could be mistaken for proof of an operation the prompt actually ordered.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'skill-router.sh');
const CATALOG = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-catalog.mjs');
const SID = 'r3-sess';
let tmp;
let n = 0;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r3-'));
  fs.mkdirSync(path.join(tmp, '.claude', 'skills'), { recursive: true });
  fs.mkdirSync(path.join(tmp, '.claude', 'ukit', 'index'), { recursive: true });
  fs.copyFileSync(CATALOG, path.join(tmp, '.claude', 'ukit', 'index', 'route-catalog.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'lane-signals.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'lane-signals.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'publication-intent.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'publication-intent.mjs'));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

function route(prompt) {
  execFileSync(HOOK, [], { cwd: tmp, env: { ...process.env, CLAUDE_PROJECT_DIR: tmp },
    input: JSON.stringify({ session_id: SID, prompt }), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  return JSON.parse(fs.readFileSync(path.join(tmp, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
}
const bash = (command, stdout = '', exit_code = 0) => recordExecutionReceipt({ projectRoot: tmp, harness: 'claude',
  payload: { session_id: SID, tool_name: 'Bash', tool_input: { command }, tool_response: { stdout, stderr: '', exit_code }, tool_use_id: `tu-${++n}` } });
const done = async (s) => (await evaluateCompletion({ state: s, ledger: (await readExecutionLedger(tmp, { session_id: SID })) || {}, cwd: tmp })).complete === true;

const PUSH = 'Run git push origin main';
const RESTART = 'Restart the decision service and verify /v1/models returns 200';

describe('R3 git operation evidence', () => {
  it('baseline: native push + clean authority and remote parity completes', async () => {
    const git = (...args) => execFileSync('git', args, { cwd: tmp, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const remote = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r3-remote-'));
    try {
      execFileSync('git', ['init', '-q', '--bare', remote]);
      git('init', '-q', '-b', 'main');
      git('config', 'user.name', 'UKit Test');
      git('config', 'user.email', 'test@example.invalid');
      fs.appendFileSync(path.join(tmp, '.git/info/exclude'), '.claude/\n.ukit/\n');
      git('commit', '--allow-empty', '-qm', 'fixture');
      git('remote', 'add', 'origin', remote);
      const s = route(PUSH);
      await bash('git push -u origin main', git('push', '-u', 'origin', 'main'));
      await bash('git status --porcelain', git('status', '--porcelain'));
      expect(await done(s)).toBe(false); // Local status cannot substitute for remote parity.
      await bash('git ls-remote origin refs/heads/main', git('ls-remote', 'origin', 'refs/heads/main'));
      expect(await done(s)).toBe(true);
    } finally { fs.rmSync(remote, { recursive: true, force: true }); }
  });
  it('a clean status alone never proves a push', async () => {
    const s = route(PUSH);
    await bash('git status --porcelain');
    expect(await done(s)).toBe(false);
  });
  it('a failed push followed by a different git mutation cannot stand in for the ordered push', async () => {
    const s = route(PUSH);
    await bash('git push origin main', '', 1);
    await bash('git commit -m x');
    await bash('git status --porcelain');
    expect(await done(s)).toBe(false);
  });
  it('a dry-run push is not a push', async () => {
    const s = route(PUSH);
    await bash('git push --dry-run origin main');
    await bash('git status --porcelain');
    expect(await done(s)).toBe(false);
  });
  it('a status scoped to another repo or a pathspec does not prove this tree clean', async () => {
    const s = route(PUSH);
    await bash('git push origin main');
    await bash('git -C /tmp/elsewhere status --porcelain');
    expect(await done(s)).toBe(false);
    await bash('git status --porcelain -- README.md');
    expect(await done(s)).toBe(false);
  });
  it('a later failing check revokes an earlier passing one', async () => {
    const s = route(PUSH);
    await bash('git push origin main');
    await bash('git fsck');
    await bash('git status --porcelain', ' M a.js\n');
    expect(await done(s)).toBe(false);
  });
  it('a check that ran BEFORE the push is stale', async () => {
    const s = route(PUSH);
    await bash('git status --porcelain');
    await bash('git push origin main');
    expect(await done(s)).toBe(false);
  });
});

describe('R3 deploy / restart operation evidence', () => {
  it('baseline: restart + matching probe completes', async () => {
    const s = route(RESTART);
    await bash('docker compose restart decision');
    await bash('curl -fsS http://localhost:8080/v1/models');
    expect(await done(s)).toBe(true);
  });
  it('an unrelated HTTP probe (different path) is not proof', async () => {
    const s = route(RESTART);
    await bash('docker compose restart decision');
    await bash('curl -fsS http://localhost:8080/health');
    expect(await done(s)).toBe(false);
  });
  it('the observed status code must be the ordered one (204 is not 200)', async () => {
    const s = route(RESTART);
    await bash('docker compose restart decision');
    await bash('curl -s -o /dev/null -w "%{http_code}" http://localhost:8080/v1/models', '204');
    expect(await done(s)).toBe(false);
    await bash('curl -s -o /dev/null -w "%{http_code}" http://localhost:8080/v1/models', '200');
    expect(await done(s)).toBe(true);
  });
  it('restarting a different service does not satisfy the named one', async () => {
    const s = route(RESTART);
    await bash('docker compose restart redis');
    await bash('curl -fsS http://localhost:8080/v1/models');
    expect(await done(s)).toBe(false);
  });
  it('a probe that ran BEFORE the restart is stale', async () => {
    const s = route(RESTART);
    await bash('curl -fsS http://localhost:8080/v1/models');
    await bash('docker compose restart decision');
    expect(await done(s)).toBe(false);
  });
  it('a dry-run restart is not a restart', async () => {
    const s = route(RESTART);
    await bash('docker compose up --dry-run decision');
    await bash('curl -fsS http://localhost:8080/v1/models');
    expect(await done(s)).toBe(false);
  });
});
