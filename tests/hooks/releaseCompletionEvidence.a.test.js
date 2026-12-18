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
it.each(['Inspect, fix src/a.js and commit. Chưa release/npm publish.'])('no-release request creates no publication debt: %s', async (prompt) => {
    state = { ...state, routingContext: { ...state.routingContext, lastExplicitUserPromptText: prompt } };
    expect((await gate()).missingEvidence).not.toContain('release-publication');
  });
it.each(['Inspect, fix src/a.js and commit. Không release/npm publish.'])('no-release request creates no publication debt: %s', async (prompt) => {
    state = { ...state, routingContext: { ...state.routingContext, lastExplicitUserPromptText: prompt } };
    expect((await gate()).missingEvidence).not.toContain('release-publication');
  });
it.each(['Inspect, fix src/a.js and commit. ĐỪNG release/npm publish.'])('no-release request creates no publication debt: %s', async (prompt) => {
    state = { ...state, routingContext: { ...state.routingContext, lastExplicitUserPromptText: prompt } };
    expect((await gate()).missingEvidence).not.toContain('release-publication');
  });
it.each(['Inspect, fix src/a.js and commit. Đừng release/npm publish.'])('no-release request creates no publication debt: %s', async (prompt) => {
    state = { ...state, routingContext: { ...state.routingContext, lastExplicitUserPromptText: prompt } };
    expect((await gate()).missingEvidence).not.toContain('release-publication');
  });
it.each(['Inspect, fix src/a.js and commit. CHƯA release/npm publish.'])('no-release request creates no publication debt: %s', async (prompt) => {
    state = { ...state, routingContext: { ...state.routingContext, lastExplicitUserPromptText: prompt } };
    expect((await gate()).missingEvidence).not.toContain('release-publication');
  });
it.each(['Inspect, fix src/a.js and commit. KHÔNG release/npm publish.'])('no-release request creates no publication debt: %s', async (prompt) => {
    state = { ...state, routingContext: { ...state.routingContext, lastExplicitUserPromptText: prompt } };
    expect((await gate()).missingEvidence).not.toContain('release-publication');
  });
it.each(['Inspect, fix src/a.js and commit. Do not release/npm publish.'])('no-release request creates no publication debt: %s', async (prompt) => {
    state = { ...state, routingContext: { ...state.routingContext, lastExplicitUserPromptText: prompt } };
    expect((await gate()).missingEvidence).not.toContain('release-publication');
  });
it.each(['Sửa gate đang đòi release-publication trái với phạm vi “chưa release/npm publish”. Không release/npm publish.'])('no-release request creates no publication debt: %s', async (prompt) => {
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
});
