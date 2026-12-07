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
describe('P1-B publication identity is the immutable tag, not the moving HEAD', () => {
const commitFile = (file, body = 'x') => {
    fs.mkdirSync(path.dirname(path.join(tmp, file)), { recursive: true });
    fs.writeFileSync(path.join(tmp, file), body); g('add', '-f', file); g('commit', '-qm', `touch ${file}`);
    g('push', '-q', 'origin', 'main');
  };
const verified = async () => { await deliver(); return gate(); };
  // package.json gains a files allow-list at the tagged commit, as in the real package.
  const withFilesAllowList = async () => {
    fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: '@x/pkg', version: '1.0.1', files: ['src/', 'bin/', '!src/internal-notes.md'] }));
    g('add', 'package.json'); g('commit', '-qm', 'files'); g('push', '-q', 'origin', 'main');
    g('tag', '-f', 'v1.0.1'); // pre-release fixture setup only; the tests below never move the tag
    g('push', '-q', '-f', 'origin', 'v1.0.1');
  };
it('UKit 3.4.44 shape: a docs-only follow-up commit keeps the verified publication valid', async () => {
    await withFilesAllowList();
    const tagBefore = g('rev-parse', 'v1.0.1^{commit}');
    await deliver();
    commitFile('docs/STATUS.md'); commitFile('docs/WORKLOG.md'); commitFile('tests/new.test.js');
    expect(g('rev-parse', 'HEAD')).not.toBe(tagBefore);
    await bash('git ls-remote origin refs/heads/main', remoteLine());
    await bash('git status --porcelain', '');
    const r = await gate();
    expect(r.missingEvidence).not.toContain('release-publication');
    expect(g('rev-parse', 'v1.0.1^{commit}')).toBe(tagBefore); // the gate never moves or recreates the tag
  });
it('negative: an unshipped-looking commit that touches shipped source is NOT a published release', async () => {
    await withFilesAllowList();
    await deliver();
    commitFile('src/a.js', 'changed after publish');
    await bash('git ls-remote origin refs/heads/main', remoteLine());
    await bash('git status --porcelain', '');
    expect((await gate()).missingEvidence).toContain('release-publication');
  });
it('negative: shipped metadata (CHANGELOG.md, package.json) changed after the tag is drift', async () => {
    await withFilesAllowList();
    await deliver();
    commitFile('CHANGELOG.md', 'new entry');
    await bash('git ls-remote origin refs/heads/main', remoteLine());
    await bash('git status --porcelain', '');
    expect((await gate()).missingEvidence).toContain('release-publication');
  });
it('negative: a file excluded by a ! pattern stays unshipped, a sibling that is included does not', async () => {
    await withFilesAllowList();
    await deliver();
    commitFile('src/internal-notes.md');
    await bash('git ls-remote origin refs/heads/main', remoteLine());
    await bash('git status --porcelain', '');
    expect((await gate()).missingEvidence).not.toContain('release-publication');
    commitFile('src/real.js');
    await bash('git ls-remote origin refs/heads/main', remoteLine());
    await bash('git status --porcelain', '');
    expect((await gate()).missingEvidence).toContain('release-publication');
  });
it('negative: a tag that is not an ancestor of HEAD (diverged history) is drift', async () => {
    await withFilesAllowList();
    await deliver();
    g('checkout', '-q', '-b', 'other', 'HEAD~1');
    commitFile('docs/other.md');
    g('checkout', '-q', 'main'); g('reset', '-q', '--hard', 'other'); g('push', '-q', '-f', 'origin', 'main');
    await bash('git ls-remote origin refs/heads/main', remoteLine());
    await bash('git status --porcelain', '');
    expect((await gate()).missingEvidence).toContain('release-publication');
  });
});
