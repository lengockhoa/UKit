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
let tmp; let bare; let state; let n;
const g = (...a) => execFileSync('git', a, { cwd: tmp, encoding: 'utf8' }).trim();
const head = () => g('rev-parse', 'HEAD');

// Release fixture (repo + bare remote + tag + first routed prompt) built once; each test gets a copy-on-write clone
// with the remote URL repointed at its own bare clone. The routed prompt (one hook spawn) is part of the golden state.
let goldenTmp; let goldenBare;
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

  it('negative: registry serving another version still blocks even when HEAD is only docs-ahead', async () => {
    await withFilesAllowList();
    await deliver({ view: '1.0.0\n' });
    commitFile('docs/STATUS.md');
    expect((await gate()).missingEvidence).toContain('release-publication');
  });

  it('negative: no publish receipt at all still blocks (a docs-only HEAD never fabricates publication)', async () => {
    await withFilesAllowList();
    await edit();
    commitFile('docs/STATUS.md');
    expect((await gate()).missingEvidence).toContain('release-publication');
  });

  it('negative: a tag whose commit carries a different package.json version is not this release', async () => {
    fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: '@x/pkg', version: '1.0.0' }));
    g('add', 'package.json'); g('commit', '-qm', 'old'); g('tag', '-f', 'v1.0.1');
    fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: '@x/pkg', version: '1.0.1' }));
    g('add', 'package.json'); g('commit', '-qm', 'bump'); g('push', '-q', 'origin', 'main');
    await bash('npm publish', '+ @x/pkg@1.0.1', 0);
    await bash('npm view @x/pkg version', '1.0.1\n');
    expect((await gate()).missingEvidence).toContain('release-publication');
  });

  it('missing tag: a repo that tags releases but has no tag for THIS version is not a proven release', async () => {
    await withFilesAllowList();
    await deliver();
    g('tag', 'v0.9.0', 'HEAD~1'); // the repo demonstrably tags releases
    g('tag', '-d', 'v1.0.1');
    commitFile('docs/STATUS.md');
    expect((await gate()).missingEvidence).toContain('release-publication');
  });

  it('a repo that never tags keeps the registry receipt as its proof (no tag = no identity to drift from)', async () => {
    await withFilesAllowList();
    await deliver();
    for (const t of g('tag', '--list').split('\n').filter(Boolean)) g('tag', '-d', t);
    commitFile('docs/STATUS.md');
    expect((await gate()).missingEvidence).not.toContain('release-publication');
  });

  it('negative: an uncommitted edit to a shipped file after the tag is not the published artifact', async () => {
    await withFilesAllowList();
    await deliver();
    commitFile('docs/STATUS.md');
    fs.mkdirSync(path.join(tmp, 'src'), { recursive: true }); fs.writeFileSync(path.join(tmp, 'src', 'a.js'), 'uncommitted change');
    expect((await gate()).missingEvidence).toContain('release-publication');
  });

  it('untracked shipped source invalidates publication even when history parity is valid', async () => {
    await withFilesAllowList();
    await deliver();
    fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'src', 'new-runtime.js'), 'export const added = true;\n');
    await bash('git status --porcelain', '?? src/new-runtime.js\n');
    expect((await gate()).missingEvidence).toContain('release-publication');
  });

  it('an uncommitted edit to an unshipped file does not invalidate the publication', async () => {
    await withFilesAllowList();
    await deliver();
    commitFile('docs/STATUS.md');
    fs.writeFileSync(path.join(tmp, 'docs', 'scratch.md'), 'notes');
    expect((await gate()).missingEvidence).not.toContain('release-publication');
  });

  it('exact-match HEAD still passes unchanged', async () => {
    expect((await verified()).complete).toBe(true);
  });
});

describe('plain publish prompts create and keep the registry obligation (resolver -> contract -> gate)', () => {
  const route = (prompt) => {
    execFileSync(HOOK, [], { cwd: tmp, env: { ...process.env, CLAUDE_PROJECT_DIR: tmp, HOME: path.join(tmp, '.home-empty'), USERPROFILE: path.join(tmp, '.home-empty') },
      input: JSON.stringify({ session_id: SID, prompt }), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
    state = JSON.parse(fs.readFileSync(path.join(tmp, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
  };
  it.each([
    'npm publish the package',
    'Please npm publish the package',
    'Now npm publish the package',
    'Publish the package to npm and verify the registry version',
    'Đưa package lên npm',
    'Phát hành bản này lên npm',
  ])('code + tests PASS without publishing does not complete: %s', async (prompt) => {
    route(prompt);
    await edit();
    await bash('npx vitest run', 'Tests 3 passed', 0);
    const r = await gate();
    expect(r.complete).not.toBe(true);
    expect(r.missingEvidence).toContain('release-publication');
  });
  it('obligation survives a continuation prompt and clears only with registry proof', async () => {
    route('npm publish the package');
    route('continue');
    await edit();
    await bash('npx vitest run', 'Tests 3 passed', 0);
    expect((await gate()).missingEvidence).toContain('release-publication');
    await deliver();
    const done = await gate();
    expect({ m: done.missingEvidence, c: done.complete }).toEqual({ m: [], c: true });
  });
  it('a task-owned registry observation alone does not prove this task published', async () => {
    route('npm publish the package');
    await bash('npm view @x/pkg version --prefer-online', '1.0.1\n');
    const result = await gate();
    expect(result.complete).not.toBe(true);
    expect(result.missingEvidence).toContain('release-publication');
  });
  it('an unrelated package publication cannot prove this candidate was published', async () => {
    route('npm publish the package');
    await bash('npm publish /other/package', '+ @other/pkg@1.0.1', 0);
    await bash('npm view @x/pkg version --prefer-online', '1.0.1\n');
    expect((await gate()).missingEvidence).toContain('release-publication');
  });
  it('publication-only operation-verification requires owned action and registry proof', async () => {
    route('npm publish the package');
    expect(state.routeSummary.executionContract.publication).toBe(true);
    expect(state.routeSummary.executionContract.operationGoal).toBeFalsy();
    // Legacy/recipe-enriched contract can still retain this class after publication became the owner.
    state.routeSummary.executionContract.completionEvidence.push('operation-verification');
    expect((await gate()).missingEvidence).toContain('operation-verification');
    await bash('npm view @x/pkg version --prefer-online', '1.0.1\n');
    expect((await gate()).missingEvidence).toContain('release-publication');
    await bash('npm publish', published(), 0);
    await bash('npm view @x/pkg@1.0.1 dist.shasum', SHA);
    await bash('npm view @x/pkg version --prefer-online', '1.0.1\n');
    const done = await gate();
    expect(done.missingEvidence).not.toContain('operation-verification');
    expect(done.missingEvidence).not.toContain('release-publication');
    // Identical registry output in another task is never proof for this one.
    state = { ...state, taskInstanceId: 'other-release-task' };
    expect((await gate()).missingEvidence).toContain('operation-verification');
  });
  it('registry proof never discharges a real Git operation goal', async () => {
    // The default fixture orders code, Git and publication, unlike publication-only routing.
    expect(state.routeSummary.executionContract.operationGoal).toBeTruthy();
    await bash('npm view @x/pkg version --prefer-online', '1.0.1\n');
    expect((await gate()).missingEvidence).toContain('operation-verification');
  });
  it('retained publication-only operation debt rejects a wrong registry version', async () => {
    route('npm publish the package');
    state.routeSummary.executionContract.completionEvidence.push('operation-verification');
    await bash('npm view @x/pkg version --prefer-online', '1.0.0\n');
    expect((await gate()).missingEvidence).toEqual(expect.arrayContaining(['operation-verification', 'release-publication']));
  });
  it('a registry version that differs from package.json is not proof', async () => {
    route('npm publish the package');
    await deliver({ view: '1.0.0\n' });
    expect((await gate()).missingEvidence).toContain('release-publication');
  });
  it.each(['Do not npm publish the package', 'Run npm publish --dry-run only', 'Fix the bug. Không npm publish.'])('negative control creates no debt: %s', async (prompt) => {
    route(prompt);
    await edit();
    expect((await gate()).missingEvidence).not.toContain('release-publication');
  });
});

describe('publication proof is bound to the exact candidate', () => {
  const moveTag = () => {
    fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'src', 'other.js'), 'other'); g('add', '-f', 'src/other.js'); g('commit', '-qm', 'other');
    g('tag', '-f', 'v1.0.1');
  };
  it('a publish receipt minted from the tagged candidate is accepted', async () => {
    await deliver();
    expect((await gate()).missingEvidence || []).not.toContain('release-publication');
  });
  it('a receipt for the same package/version but another candidate is not reusable proof', async () => {
    await deliver();
    moveTag();
    expect((await gate()).missingEvidence).toContain('release-publication');
  });
  it('a publish from a dirty tree carries no candidate and is insufficient', async () => {
    fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: '@x/pkg', version: '1.0.1', dirty: true }));
    await deliver();
    expect((await gate()).missingEvidence).toContain('release-publication');
  });
});

describe('publication proof is bound to the published artifact integrity', () => {
  it('registry shasum equal to the publish shasum is accepted, and grants nothing by itself', async () => {
    await deliver();
    const r = await gate();
    expect(r.missingEvidence || []).not.toContain('release-publication');
    expect(state.routeSummary.executionContract.conditionalObligations).toBeUndefined();
  });
  it.each([
    ['swapped artifact (registry shasum differs)', { registrySha: 'b'.repeat(40) }],
    ['publish receipt without integrity', { sha: '' }],
    ['no registry shasum observation', { registrySha: '' }],
  ])('%s is rejected', async (_n, opts) => {
    await deliver(opts);
    expect((await gate()).missingEvidence).toContain('release-publication');
  });
  it('a later version-only view keeps the shasum binding, but a re-publish invalidates it', async () => {
    await deliver();
    await bash('npm view @x/pkg version', '1.0.1\n');
    expect((await gate()).missingEvidence || []).not.toContain('release-publication');
    await bash('npm publish', published('c'.repeat(40)));
    await bash('npm view @x/pkg version', '1.0.1\n');
    expect((await gate()).missingEvidence).toContain('release-publication');
  });
  it.each([
    ['another package', 'npm view @y/other@1.0.1 dist.shasum'],
    ['another version', 'npm view @x/pkg@1.0.0 dist.shasum'],
  ])('a shasum view of %s never binds this publication', async (_n, command) => {
    await deliver({ registrySha: '' });
    await bash(command, SHA);
    await bash('npm view @x/pkg version', '1.0.1\n');
    expect((await gate()).missingEvidence).toContain('release-publication');
  });
  it('a version view of another version cannot inherit a carried shasum', async () => {
    await deliver();
    await bash('npm view @x/pkg@1.0.0 version', '1.0.0\n');
    expect((await gate()).missingEvidence).toContain('release-publication');
  });
});
