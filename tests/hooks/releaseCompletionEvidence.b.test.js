// @test-size large
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cloneTree } from '../helpers/fastFixture.js';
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
let tmp;
let bare;
let state;
let n;
const g = (...a) => execFileSync('git', a, { cwd: tmp, encoding: 'utf8' }).trim();
const head = () => g('rev-parse', 'HEAD');
// Release fixture (repo + bare remote + tag + first routed prompt) built once; each test gets a copy-on-write clone
// with the remote URL repointed at its own bare clone. The routed prompt (one hook spawn) is part of the golden state.
let goldenTmp;
let goldenBare;
beforeAll(() => {
  goldenTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-rel-golden-'));
  goldenBare = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bare-golden-'));
  tmp = goldenTmp; bare = goldenBare;
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]);
  fs.mkdirSync(path.join(tmp, '.claude', 'ukit', 'index'), { recursive: true });
  fs.mkdirSync(path.join(tmp, '.claude', 'skills'), { recursive: true });
  fs.copyFileSync(CATALOG, path.join(tmp, '.claude', 'ukit', 'index', 'route-catalog.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'lane-signals.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'lane-signals.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'publication-intent.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'publication-intent.mjs'));
  fs.cpSync(path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime'), path.join(tmp, '.claude', 'ukit', 'runtime'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: '@x/pkg', version: '1.0.1' }));
  g('init', '-q', '-b', 'main'); g('config', 'user.email', 'a@b.c'); g('config', 'user.name', 'n');
  fs.appendFileSync(path.join(tmp, '.git', 'info', 'exclude'), '.claude/\n.ukit/\n');
  g('add', '.'); g('commit', '-qm', 'release'); g('remote', 'add', 'origin', bare);
  g('push', '-q', '-u', 'origin', 'main'); g('tag', 'v1.0.1'); g('push', '-q', 'origin', 'v1.0.1');
  execFileSync(HOOK, [], { cwd: tmp, env: { ...process.env, CLAUDE_PROJECT_DIR: tmp, HOME: path.join(tmp, ".home-empty"), USERPROFILE: path.join(tmp, ".home-empty") },
    input: JSON.stringify({ session_id: SID, prompt: PROMPT }), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
});
afterAll(() => { fs.rmSync(goldenTmp, { recursive: true, force: true }); fs.rmSync(goldenBare, { recursive: true, force: true }); });
beforeEach(() => {
  n = 0;
  tmp = cloneTree(goldenTmp, fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-rel-')));
  bare = cloneTree(goldenBare, fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bare-')));
  g('remote', 'set-url', 'origin', bare);
  state = JSON.parse(fs.readFileSync(path.join(tmp, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
});
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(bare, { recursive: true, force: true }); });
const rec = (tool_name, tool_input, tool_response = {}) => recordExecutionReceipt({ projectRoot: tmp, harness: 'claude',
  payload: { session_id: SID, tool_name, tool_input, tool_response, tool_use_id: `tu-${++n}` } });
const bash = (command, stdout = '', exit_code = 0) => rec('Bash', { command }, { stdout, stderr: '', exit_code });
const gate = async () => evaluateCompletion({ state, ledger: (await readExecutionLedger(tmp, { session_id: SID })) || {}, cwd: tmp });
const edit = () => rec('Edit', { file_path: path.join(tmp, 'src/a.js') });
const remoteLine = (sha = head()) => `${sha}\trefs/heads/main\n`;
const SHA = 'a'.repeat(40);
const published = (sha = SHA) => `npm notice shasum:       ${sha}\n+ @x/pkg@1.0.1`;
async function deliver({ view = '1.0.1\n', publishExit = 0, lsRemote = remoteLine(), status = '', sha = SHA, registrySha = SHA, verify = true } = {}) {
  await edit();
  // v4 M1: a code-editing (local-build) release also owes verification of the change itself.
  if (verify) await bash('npx vitest run tests/a.test.js', 'Tests  1 passed (1)\n', 0);
  await bash('git add -A && git commit -qm x', '', 0);
  await bash('git push origin main', '', 0);
  await bash('npm publish', sha ? published(sha) : '+ @x/pkg@1.0.1', publishExit);
  if (registrySha) await bash('npm view @x/pkg@1.0.1 dist.shasum', registrySha);
  await bash('npm view @x/pkg version', view);
  await bash("git rev-parse HEAD 'v1.0.1^{commit}'", `${head()}\n${head()}\n`);
  await bash('git ls-remote origin refs/heads/main', lsRemote);
  await bash('git status --porcelain', status);
}
describe('release completion evidence', () => {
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
it('v4 M1: full publication proof without verifying the code change stays incomplete (verification-evidence only)', async () => {
    await deliver({ verify: false });
    const r = await gate();
    expect(r.complete).not.toBe(true);
    expect(r.missingEvidence).toEqual(['verification-evidence']);
  });
it('R02: BLOCK first, then later native receipts flip the next Stop evaluation to PASS', async () => {
    await edit();
    const first = await gate();
    expect(first.continue).toBe(true);
    expect(first.missingEvidence).toEqual(expect.arrayContaining(['operation-verification', 'release-publication']));
    await deliver();
    expect((await gate()).complete).toBe(true);
  });
it('CASE B: registry state without attributable publication remains unproven without republishing', async () => {
    await edit();
    await bash('git commit --allow-empty -m reconcile', g('commit', '--allow-empty', '-m', 'reconcile'));
    await bash('git push origin main', g('push', 'origin', 'main'), 0);
    await bash('git ls-remote origin refs/heads/main', g('ls-remote', 'origin', 'refs/heads/main'));
    await bash('git status --porcelain', '');
    await bash('npm view @x/pkg version --prefer-online', '1.0.1\n');
    expect((await gate()).missingEvidence).toContain('release-publication');
    expect((await gate()).missingEvidence).toContain('release-publication'); // stable, without another publish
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
});
