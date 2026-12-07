import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { cloneTree } from '../helpers/fastFixture.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// Owner-authorized docs-only git publication inside a handoff-create session
// (handoff-model-guard.sh createScopeVerdict), plus the create-scope delegation
// isolation refusal. All fixtures are real local git repos in the OS temp dir —
// no live provider; omp/Claude are exercised through their documented payload
// shapes at the shared hook entrypoint, never claimed as a live host replay.
// Codex has no pre-tool hooks (advisory only) and is covered by a
// documentation-presence assertion, never claimed as enforced.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'handoff-model-guard.sh');
const SPAWN_TIMEOUT_MS = 20_000;

const CREATE_TAG = '<command-name>/ukit:handoff-create</command-name>\n<command-args>plan x</command-args>';
// The expanded command body a Claude Code session records as a user turn — it
// contains "NO git commit. NO git push." and must never self-authorize.
const CREATE_COMMAND_BODY = `${CREATE_TAG}\n> **NO git commit. NO git push.** This phase only writes docs files.`;
const FULLSTACK_TAG = '<command-name>/ukit:handoff-fullstack</command-name>';

let tmp;

function git(cwd, ...args) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr || r.stdout}`);
  return r.stdout;
}

function runHook({ input, projectDir = tmp.repo } = {}) {
  const env = { ...process.env, CLAUDE_PROJECT_DIR: projectDir };
  delete env.UKIT_TIER_OVERRIDE;
  env.UKIT_HOOK_DEADLINE_MS = String(SPAWN_TIMEOUT_MS);
  const r = spawnSync('bash', [HOOK], {
    cwd: projectDir,
    env,
    input: JSON.stringify(input),
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT_MS,
    killSignal: 'SIGKILL',
  });
  return { status: Number.isFinite(r.status) ? r.status : 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

function transcript(entries, name = 't.jsonl') {
  const f = path.join(tmp.repo, name);
  fs.writeFileSync(f, entries.map((e) => JSON.stringify(e)).join('\n') + '\n');
  return f;
}

const user = (text) => ({ type: 'user', message: { role: 'user', content: text } });
const assistant = (text) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } });
const bash = (command, t) => ({ session_id: 's1', transcript_path: t, tool_name: 'Bash', tool_input: { command } });
const delegate = (t, input, toolName = 'Agent') => ({ session_id: 's1', transcript_path: t, tool_name: toolName, tool_input: input });

// Real local repo with an initial docs commit, a bare origin, and main pushed
// with upstream tracking — so the guard's outgoing verification has true data.
function initRepo(base = tmp) {
  const saved = tmp;
  tmp = base;
  try { buildRepo(); } finally { tmp = saved; }
}

function buildRepo() {
  tmp.repo = path.join(tmp.root, 'repo');
  tmp.remote = path.join(tmp.root, 'origin.git');
  fs.mkdirSync(tmp.repo, { recursive: true });
  git(tmp.root, 'init', '-q', '-b', 'main', 'repo');
  git(tmp.repo, 'config', 'user.email', 't@t');
  git(tmp.repo, 'config', 'user.name', 't');
  fs.mkdirSync(path.join(tmp.repo, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(tmp.repo, 'docs/PLAN.md'), '# plan\n');
  git(tmp.repo, 'add', '-A');
  git(tmp.repo, 'commit', '-q', '-m', 'init');
  git(tmp.root, 'init', '-q', '--bare', 'origin.git');
  git(tmp.remote, 'symbolic-ref', 'HEAD', 'refs/heads/main'); // a real remote's HEAD names an existing branch
  git(tmp.repo, 'remote', 'add', 'origin', tmp.remote);
  git(tmp.repo, 'push', '-q', '-u', 'origin', 'main');
  git(tmp.repo, 'remote', 'set-head', 'origin', '--auto');
}

function stage(rel, content = 'x\n') {
  fs.mkdirSync(path.dirname(path.join(tmp.repo, rel)), { recursive: true });
  fs.writeFileSync(path.join(tmp.repo, rel), content);
  git(tmp.repo, 'add', rel);
}

function commit(rel, message, content = 'x\n') {
  stage(rel, content);
  git(tmp.repo, 'commit', '-q', '-m', message);
}

function authAuditRows() {
  const f = path.join(tmp.repo, '.ukit/storage/cache/handoff-phase-audit.jsonl');
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
}

// Built once per file; every test gets a copy-on-write clone. Absolute paths git recorded
// (remote url) are rewritten textually, so no per-test git spawn is needed.
let golden;
beforeAll(() => {
  golden = { root: fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-owner-git-golden-'))) };
  initRepo(golden);
});
afterAll(() => fs.rmSync(golden.root, { recursive: true, force: true }));

beforeEach(() => {
  tmp = { root: fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-owner-git-'))) };
  cloneTree(golden.root, tmp.root);
  tmp.repo = path.join(tmp.root, 'repo');
  tmp.remote = path.join(tmp.root, 'origin.git');
  const cfg = path.join(tmp.repo, '.git', 'config');
  fs.writeFileSync(cfg, fs.readFileSync(cfg, 'utf8').split(path.join(golden.root, 'origin.git')).join(tmp.remote));
});

afterEach(() => {
  fs.rmSync(tmp.root, { recursive: true, force: true });
});

describe('owner-authorized docs-only publication in a create session', () => {
  it('RED happy: owner user text authorizes a docs-only commit of staged docs', () => {
    stage('docs/SPEC.md');
    const t = transcript([user(CREATE_COMMAND_BODY), user('commit the docs now')]);
    const r = runHook({ input: bash('git commit -m "docs: plan"', t) });
    expect({ status: r.status, stderr: r.stderr }).toEqual({ status: 0, stderr: '' });
    const rows = authAuditRows().filter((x) => x.decision === 'allow');
    expect(rows.some((x) => x.cls === 'owner-git-publish' && x.op === 'commit')).toBe(true);
  });

  it('RED happy: owner user text authorizes a docs-only push of docs-only outgoing commits', () => {
    commit('docs/notes.md', 'docs: notes');
    const t = transcript([user(CREATE_COMMAND_BODY), user('push the docs to origin please')]);
    expect(runHook({ input: bash('git push', t) }).status).toBe(0);
    expect(runHook({ input: bash('git push origin main', t) }).status).toBe(0);
  });

  it('push inspects every outgoing commit: a reverted source commit is still denied', () => {
    commit('src/evil.js', 'feat: source', 'let x = 1;\n');
    fs.rmSync(path.join(tmp.repo, 'src/evil.js'));
    git(tmp.repo, 'add', '-A');
    git(tmp.repo, 'commit', '-q', '-m', 'revert source');
    // net tree diff origin/main..HEAD is empty, but the outgoing history touched src/
    expect(git(tmp.repo, 'diff', '--name-only', 'origin/main..HEAD')).toBe('');
    const t = transcript([user(CREATE_COMMAND_BODY), user('push the docs to origin please')]);
    const r = runHook({ input: bash('git push', t) });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('src/evil.js');
  });

  it('without an owner user turn, git commit/push stay blocked', () => {
    stage('docs/SPEC.md');
    const t = transcript([user(CREATE_COMMAND_BODY)]);
    expect(runHook({ input: bash('git commit -m docs', t) }).status).toBe(2);
    commit('docs/n2.md', 'docs: n2');
    const r = runHook({ input: bash('git push', t) });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('handoff-create is planning-only');
  });

  it('assistant prose never authorizes; a command-template turn never self-authorizes', () => {
    stage('docs/SPEC.md');
    const t1 = transcript([user(CREATE_COMMAND_BODY), assistant('I will commit and push the docs')]);
    expect(runHook({ input: bash('git commit -m docs', t1) }).status).toBe(2);
    // the expanded command body alone carries "NO git commit. NO git push."
    const t2 = transcript([user(CREATE_COMMAND_BODY)]);
    expect(runHook({ input: bash('git commit -m docs', t2) }).status).toBe(2);
  });

  it('the LATEST owner text decides: a newer revocation wins, a newer re-grant is honored', () => {
    stage('docs/SPEC.md');
    const revoked = transcript([user(CREATE_COMMAND_BODY), user('commit the docs'), user('do not commit anything yet')]);
    expect(runHook({ input: bash('git commit -m docs', revoked) }).status).toBe(2);
    const granted = transcript([user(CREATE_COMMAND_BODY), user('do not commit anything yet'), user('ok, commit the docs now')]);
    expect(runHook({ input: bash('git commit -m docs', granted) }).status).toBe(0);
  });

  it('staged scope is enforced: source, mixed, tests and an empty index are denied even with owner text', () => {
    const t = transcript([user(CREATE_COMMAND_BODY), user('commit the docs')]);
    stage('src/x.js');
    expect(runHook({ input: bash('git commit -m x', t) }).status).toBe(2);
    git(tmp.repo, 'reset', '-q');
    stage('docs/a.md');
    stage('src/y.js');
    expect(runHook({ input: bash('git commit -m x', t) }).status).toBe(2);
    git(tmp.repo, 'reset', '-q');
    stage('tests/a.test.js');
    expect(runHook({ input: bash('git commit -m x', t) }).status).toBe(2);
    git(tmp.repo, 'reset', '-q');
    expect(runHook({ input: bash('git commit -m x', t) }).status).toBe(2);
  });

  it('only a pure, strictly parsed git publication command may use the exception', () => {
    stage('docs/SPEC.md');
    const t = transcript([user(CREATE_COMMAND_BODY), user('commit the docs')]);
    for (const cmd of [
      'git add docs/SPEC.md && git commit -m docs',
      'git commit -m docs; git push',
      'git -C /tmp commit -m docs',
      'git -c core.hooksPath=/tmp commit -m docs',
      'git --git-dir=/tmp/.git commit -m docs',
      'git --work-tree=/tmp commit -m docs',
      'git commit -a -m docs',
      'git commit --amend -m docs',
      'git commit --no-verify -m docs',
      'echo hi > docs/x.md && git commit -m docs',
      'git commit -m "$(cat docs/msg)"',
    ]) {
      const r = runHook({ input: bash(cmd, t) });
      expect({ cmd, status: r.status }).toEqual({ cmd, status: 2 });
    }
  });

  it('push deny-list and unverifiable outgoing sets stay denied even with owner text', () => {
    const t = transcript([user(CREATE_COMMAND_BODY), user('push the docs to origin please')]);
    for (const cmd of ['git push --force', 'git push -f origin main', 'git push --mirror', 'git push --all', 'git push --tags', 'git push origin :main', 'git push origin main docs-extra']) {
      expect({ cmd, status: runHook({ input: bash(cmd, t) }).status }).toEqual({ cmd, status: 2 });
    }
    // no upstream for a fresh branch: outgoing set cannot be verified
    git(tmp.repo, 'checkout', '-q', '-b', 'feature');
    commit('docs/f.md', 'docs: f');
    expect(runHook({ input: bash('git push', t) }).status).toBe(2);
  });
});

describe('review hardening: grant semantics, scope, and failclosed git reads', () => {
  it('RED: questions/history/quoted text are not orders and never authorize', () => {
    stage('docs/SPEC.md');
    for (const txt of ['why did the commit fail?', 'the push failed yesterday, docs', '"commit the docs"']) {
      const t = transcript([user(CREATE_COMMAND_BODY), user(txt)]);
      expect({ txt, status: runHook({ input: bash('git commit -m docs', t) }).status }).toEqual({ txt, status: 2 });
    }
  });

  it('RED: a commit grant never authorizes push; a push grant never authorizes commit', () => {
    commit('docs/g.md', 'docs: g');
    const onlyCommit = transcript([user(CREATE_COMMAND_BODY), user('commit the docs')]);
    expect(runHook({ input: bash('git push', onlyCommit) }).status).toBe(2);
    stage('docs/h.md');
    const onlyPush = transcript([user(CREATE_COMMAND_BODY), user('push the docs to origin')]);
    expect(runHook({ input: bash('git commit -m h', onlyPush) }).status).toBe(2);
  });

  it('RED: foreign-session and sidechain user turns never authorize', () => {
    stage('docs/SPEC.md');
    const foreign = { ...user('commit the docs now'), sessionId: 'other-session' };
    const side = { ...user('commit the docs now'), isSidechain: true };
    expect(runHook({ input: bash('git commit -m docs', transcript([user(CREATE_COMMAND_BODY), foreign])) }).status).toBe(2);
    expect(runHook({ input: bash('git commit -m docs', transcript([user(CREATE_COMMAND_BODY), side])) }).status).toBe(2);
  });

  it('RED: staged rename from source to docs is denied (no rename detection hides the old path)', () => {
    commit('src/moved.js', 'feat: src', 'let x = 1;\n');
    git(tmp.repo, 'mv', 'src/moved.js', 'docs/moved.md');
    const t = transcript([user(CREATE_COMMAND_BODY), user('commit the docs now')]);
    expect(runHook({ input: bash('git commit -m mv', t) }).status).toBe(2);
  });

  it('RED: a staged symlink or submodule under docs is not a regular docs payload', () => {
    fs.symlinkSync('/etc/hosts', path.join(tmp.repo, 'docs/link.md'));
    git(tmp.repo, 'add', 'docs/link.md');
    const t = transcript([user(CREATE_COMMAND_BODY), user('commit the docs now')]);
    expect(runHook({ input: bash('git commit -m link', t) }).status).toBe(2);
  });

  it('RED: remote.<r>.mirror and push.followTags deny the push even with an upstream', () => {
    commit('docs/m.md', 'docs: m');
    const t = transcript([user(CREATE_COMMAND_BODY), user('push the docs to origin')]);
    git(tmp.repo, 'config', 'push.followTags', 'true');
    expect(runHook({ input: bash('git push', t) }).status).toBe(2);
    git(tmp.repo, 'config', '--unset', 'push.followTags');
    git(tmp.repo, 'config', 'remote.origin.mirror', 'true');
    expect(runHook({ input: bash('git push', t) }).status).toBe(2);
  });

  it('RED: a colon refspec that redirects the destination is denied', () => {
    commit('docs/r.md', 'docs: r');
    const t = transcript([user(CREATE_COMMAND_BODY), user('push the docs to origin')]);
    expect(runHook({ input: bash('git push origin main:other', t) }).status).toBe(2);
  });

  it('RED: a new remote branch without a create order is denied', () => {
    git(tmp.repo, 'checkout', '-q', '-b', 'newb');
    commit('docs/n.md', 'docs: n');
    const t = transcript([user(CREATE_COMMAND_BODY), user('push the docs to origin')]);
    expect(runHook({ input: bash('git push -u origin newb', t) }).status).toBe(2);
  });

  it('RED: an explicit create order allows a docs-only root push -u to a new remote branch', () => {
    git(tmp.repo, 'checkout', '-q', '-b', 'docsroot');
    commit('docs/root.md', 'docs: root');
    const t = transcript([user(CREATE_COMMAND_BODY), user('create branch docsroot and push the docs')]);
    const r = runHook({ input: bash('git push -u origin docsroot', t) });
    expect({ status: r.status, stderr: r.stderr }).toEqual({ status: 0, stderr: '' });
  });
});

describe('creation path and per-op scope negatives', () => {
  const createOrder = 'create branch docsroot and push the docs';
  const newBranch = (name, files) => {
    git(tmp.repo, 'checkout', '-q', '-b', name);
    for (const f of files) commit(f, `docs: ${f}`);
  };

  it('live baseline: a deleted cached origin/HEAD no longer governs — bounded docs-only root is allowed', () => {
    git(tmp.repo, 'remote', 'set-head', 'origin', '-d');
    git(tmp.repo, 'update-ref', '-d', 'refs/remotes/origin/HEAD');
    newBranch('docsroot', ['docs/root.md']);
    const t = transcript([user(CREATE_COMMAND_BODY), user(createOrder)]);
    const r = runHook({ input: bash('git push -u origin docsroot', t) });
    expect({ status: r.status, stderr: r.stderr }).toEqual({ status: 0, stderr: '' });
  });

  it('live baseline: a remote whose default head names a branchless ref denies creation', () => {
    newBranch('docsroot', ['docs/root.md']);
    git(tmp.remote, 'symbolic-ref', 'HEAD', 'refs/heads/no-such');
    const t = transcript([user(CREATE_COMMAND_BODY), user(createOrder)]);
    const r = runHook({ input: bash('git push -u origin docsroot', t) });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('default head');
  });

  it('ref mismatch: pushing a different branch than the current one is denied', () => {
    newBranch('docsroot', ['docs/root.md']);
    const t = transcript([user(CREATE_COMMAND_BODY), user(createOrder)]);
    expect(runHook({ input: bash('git push -u origin main:docsroot', t) }).status).toBe(2);
    expect(runHook({ input: bash('git push -u origin otherbranch', t) }).status).toBe(2);
  });

  it('existing remote branch: a create order cannot bypass pinning for an already-published branch', () => {
    newBranch('docsroot', ['docs/root.md']);
    git(tmp.repo, 'push', '-q', 'origin', 'docsroot'); // publishes; creates tracking ref, no upstream
    commit('docs/second.md', 'docs: second');
    const t = transcript([user(CREATE_COMMAND_BODY), user(createOrder)]);
    const r = runHook({ input: bash('git push -u origin docsroot', t) });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('upstream');
  });

  it('empty remote root: a docs-only initial push with create order is allowed', () => {
    git(tmp.root, 'init', '-q', '--bare', 'empty.git');
    git(tmp.repo, 'remote', 'add', 'empty', path.join(tmp.root, 'empty.git'));
    newBranch('docsroot', ['docs/root.md']);
    const t = transcript([user(CREATE_COMMAND_BODY), user(createOrder)]);
    expect(runHook({ input: bash('git push -u empty docsroot', t) }).status).toBe(0);
  });

  it('empty remote root: a mixed initial push (docs + source) is denied', () => {
    git(tmp.root, 'init', '-q', '--bare', 'empty2.git');
    git(tmp.repo, 'remote', 'add', 'empty2', path.join(tmp.root, 'empty2.git'));
    newBranch('docsroot', ['docs/root.md', 'src/bad.js']);
    const t = transcript([user(CREATE_COMMAND_BODY), user(createOrder)]);
    expect(runHook({ input: bash('git push -u empty2 docsroot', t) }).status).toBe(2);
  });

  it('dangerous outgoing source: a docs-named commit that adds a source file in history is denied', () => {
    newBranch('docsroot', ['docs/root.md']);
    commit('src/hidden.js', 'feat: sneaky', 'x\n');
    const t = transcript([user(CREATE_COMMAND_BODY), user(createOrder)]);
    expect(runHook({ input: bash('git push -u origin docsroot', t) }).status).toBe(2);
  });

  it('stale tracking: a remote rewound behind the local ref hides outgoing source — the ls-remote pin denies', () => {
    // origin/main used to contain the source commit, then the remote was reset
    // back. The stale tracking ref makes `git push` look like a no-op; the pin
    // compares the local ref with the remote's ACTUAL head and denies.
    commit('src/published.js', 'feat: published', 'let p = 1;\n');
    git(tmp.repo, 'push', '-q', 'origin', 'main');
    const baseSha = git(tmp.repo, 'rev-parse', 'main~1').trim();
    git(tmp.remote, 'update-ref', 'refs/heads/main', baseSha); // rewind the remote
    const t = transcript([user(CREATE_COMMAND_BODY), user('push the docs to origin')]);
    const r = runHook({ input: bash('git push', t) });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('stale');
  });

  it('VN per-op happy: Vietnamese commit order authorizes a docs commit', () => {
    stage('docs/vn.md');
    const t = transcript([user(CREATE_COMMAND_BODY), user('commit tài liệu docs này đi')]);
    expect(runHook({ input: bash('git commit -m vn', t) }).status).toBe(0);
  });

  it('VN revocation: the same repo/staged state transitions allow→deny when a VN negation is appended', () => {
    // push op: grant alone allows; grant + appended VN negation denies
    commit('docs/vp.md', 'docs: vp');
    const pushGrant = transcript([user(CREATE_COMMAND_BODY), user('đẩy docs lên origin giúp tôi')]);
    expect(runHook({ input: bash('git push', pushGrant) }).status).toBe(0);
    const pushRevoked = transcript([user(CREATE_COMMAND_BODY), user('đẩy docs lên origin giúp tôi'), user('đừng push docs nữa')]);
    expect(runHook({ input: bash('git push', pushRevoked) }).status).toBe(2);
    // commit op: identical transition on the same staged state
    stage('docs/vnr.md');
    const commitGrant = transcript([user(CREATE_COMMAND_BODY), user('commit tài liệu docs này đi')]);
    expect(runHook({ input: bash('git commit -m vnr', commitGrant) }).status).toBe(0);
    const commitRevoked = transcript([user(CREATE_COMMAND_BODY), user('commit tài liệu docs này đi'), user('đừng commit tài liệu nữa')]);
    expect(runHook({ input: bash('git commit -m vnr', commitRevoked) }).status).toBe(2);
  });
});

describe('affirmative-order and live-baseline hardening', () => {
  it('status/mention phrasing is not an order (absence-of-negative no longer grants)', () => {
    stage('docs/SPEC.md');
    for (const txt of ['The docs push is pending', 'docs commit status?', 'I mentioned push in docs earlier']) {
      const t = transcript([user(CREATE_COMMAND_BODY), user(txt)]);
      expect({ txt, status: runHook({ input: bash('git commit -m docs', t) }).status }).toEqual({ txt, status: 2 });
    }
  });

  it('affirmative EN/VN orders in command position still grant', () => {
    stage('docs/SPEC.md');
    for (const txt of ['please commit the docs', 'commit the docs now', 'hãy commit tài liệu docs']) {
      const t = transcript([user(CREATE_COMMAND_BODY), user(txt)]);
      expect({ txt, status: runHook({ input: bash('git commit -m docs', t) }).status }).toEqual({ txt, status: 0 });
    }
  });

  it('live remote listing failure denies creation (no empty-remote assumption)', () => {
    git(tmp.root, 'init', '-q', '--bare', 'gone.git');
    git(tmp.repo, 'remote', 'add', 'gone', path.join(tmp.root, 'gone.git'));
    git(tmp.repo, 'checkout', '-q', '-b', 'docsroot');
    commit('docs/g.md', 'docs: g');
    fs.rmSync(path.join(tmp.root, 'gone.git'), { recursive: true, force: true });
    const t = transcript([user(CREATE_COMMAND_BODY), user('create branch docsroot and push the docs')]);
    expect(runHook({ input: bash('git push -u gone docsroot', t) }).status).toBe(2);
  });

  it('live creation: an existing remote branch name is denied even with a create order', () => {
    git(tmp.repo, 'checkout', '-q', '-b', 'main2');
    commit('docs/a.md', 'docs: a');
    git(tmp.repo, 'push', '-q', 'origin', 'main2');
    git(tmp.repo, 'checkout', '-q', '-b', 'main2b');
    commit('docs/b.md', 'docs: b');
    git(tmp.repo, 'branch', '-q', '-f', 'main2', 'main2b');
    const t = transcript([user(CREATE_COMMAND_BODY), user('create branch main2 and push the docs')]);
    expect(runHook({ input: bash('git push -u origin main2', t) }).status).toBe(2);
  });

  it('live creation: a remote default head whose commit is absent locally denies', () => {
    git(tmp.root, 'init', '-q', '--bare', 'hd.git');
    git(tmp.repo, 'remote', 'add', 'hd', path.join(tmp.root, 'hd.git'));
    git(tmp.repo, 'push', '-q', 'hd', 'main');
    // remote now has a default head; replace it with a commit unknown locally
    const other = path.join(tmp.root, 'other');
    git(tmp.root, 'init', '-q', '-b', 'main', 'other');
    git(other, 'config', 'user.email', 't@t');
    git(other, 'config', 'user.name', 't');
    fs.writeFileSync(path.join(other, 'x.md'), 'x\n');
    git(other, 'add', '-A');
    git(other, 'commit', '-q', '-m', 'remote-only');
    git(other, 'push', '-q', path.join(tmp.root, 'hd.git'), 'main:refs/heads/main', '-f');
    git(tmp.repo, 'checkout', '-q', '-b', 'docsroot');
    commit('docs/h.md', 'docs: h');
    const t = transcript([user(CREATE_COMMAND_BODY), user('create branch docsroot and push the docs')]);
    expect(runHook({ input: bash('git push -u hd docsroot', t) }).status).toBe(2);
  });
});

describe('bounded transcript scan parity (mirrors of the 32MiB window edges, no worktrees)', () => {
  it('sparse >32MiB transcript: create entry only in the last 1MiB still blocks source writes', () => {
    const big = path.join(tmp.root, 'big-b.jsonl');
    fs.writeFileSync(big, JSON.stringify(user('hello')) + '\n');
    fs.truncateSync(big, 32 * 1024 * 1024 + 1024 * 1024);
    fs.appendFileSync(big, '\n' + JSON.stringify(user(CREATE_COMMAND_BODY)) + '\n');
    const r = runHook({ input: { session_id: 's1', transcript_path: big, tool_name: 'Write', tool_input: { file_path: path.join(tmp.repo, 'src/x.js'), content: 'x' } } });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('deny-exec-surface');
  });

  it('sparse >32MiB transcript: a grant beyond the 32MiB tail is stale and never authorizes', () => {
    const big = path.join(tmp.root, 'big-a.jsonl');
    fs.writeFileSync(big, JSON.stringify(user(CREATE_COMMAND_BODY)) + '\n' + JSON.stringify(user('commit the docs now')) + '\n');
    fs.truncateSync(big, 32 * 1024 * 1024 + 1024);
    fs.appendFileSync(big, '\n' + JSON.stringify(user(CREATE_COMMAND_BODY)) + '\n');
    stage('docs/SPEC.md');
    expect(runHook({ input: bash('git commit -m docs', big) }).status).toBe(2);
  });

  it('sparse >32MiB transcript: a grant inside the 32MiB tail authorizes', () => {
    const big = path.join(tmp.root, 'big-c.jsonl');
    fs.writeFileSync(big, JSON.stringify(user(CREATE_COMMAND_BODY)) + '\n');
    fs.truncateSync(big, 32 * 1024 * 1024);
    fs.appendFileSync(big, '\n' + JSON.stringify(user(CREATE_COMMAND_BODY)) + '\n' + JSON.stringify(user('commit the docs now')) + '\n');
    stage('docs/SPEC.md');
    expect(runHook({ input: bash('git commit -m docs', big) }).status).toBe(0);
  });
});

describe('create-scope delegation refuses isolation (native fields)', () => {
  it('RED: isolation/isolated on a create delegation is denied; explicit none is not', () => {
    const t = transcript([user(CREATE_COMMAND_BODY)]);
    const cases = [
      [{ subagent_type: 'handoff-planner', prompt: 'x', isolation: 'worktree' }, 2],
      [{ subagent_type: 'handoff-planner', prompt: 'x', isolated: true }, 2],
      [{ subagent_type: 'handoff-planner', prompt: 'x', isolation: 'remote' }, 2],
      [{ subagent_type: 'handoff-planner', prompt: 'x', isolated: false }, 0],
      [{ subagent_type: 'handoff-planner', prompt: 'x', isolation: 'none' }, 0],
      [{ subagent_type: 'handoff-planner', prompt: 'x' }, 0],
      // omp batch shape: the native `task` tool with tasks[].agent
      [{ tasks: [{ agent: 'handoff-planner', task: 'x' }, { agent: 'reviewer', task: 'y', isolation: 'worktree' }] }, 2],
      [{ tasks: [{ agent: 'handoff-planner', task: 'x', isolated: true }] }, 2],
      [{ tasks: [{ agent: 'handoff-planner', task: 'x', isolated: false }] }, 0],
    ];
    for (const [input, status] of cases) {
      const r = runHook({ input: delegate(t, input, Array.isArray(input.tasks) ? 'Task' : 'Agent') });
      expect({ input, status: r.status }).toEqual({ input, status });
      if (status === 2) expect(r.stderr).toContain('isolation');
    }
  });

  it('non-create sessions keep dispatching isolated agents', () => {
    const t = transcript([user(CREATE_TAG), user(FULLSTACK_TAG)]);
    expect(runHook({ input: delegate(t, { subagent_type: 'feature-implementer', prompt: 'x', isolation: 'worktree' }) }).status).toBe(0);
  });
});

describe('scope regression and compatibility', () => {
  it('docs writes stay allowed and source writes stay blocked in create scope', () => {
    const t = transcript([user(CREATE_COMMAND_BODY)]);
    const write = (rel) => runHook({ input: { session_id: 's1', transcript_path: t, tool_name: 'Write', tool_input: { file_path: path.join(tmp.repo, rel), content: 'x' } } });
    expect(write('docs/a.md').status).toBe(0);
    expect(write('src/a.js').status).toBe(2);
  });

  it('non-create sessions are unaffected by the publication exception', () => {
    stage('docs/SPEC.md');
    const t = transcript([user(CREATE_TAG), user(FULLSTACK_TAG)]);
    expect(runHook({ input: bash('git commit -m docs', t) }).status).toBe(0);
  });

  it('Codex stays advisory-only: the command documents the hook gap (no enforcement claim)', () => {
    const md = fs.readFileSync(path.join(ROOT, 'template_project', '.claude', 'commands', 'ukit', 'handoff-create.md'), 'utf8');
    expect(md).toMatch(/Codex[^]*?no pre-tool[^]*?advisory/);
    expect(md).toMatch(/owner[^]*?(commit|push)[^]*?docs/i);
  });
});
