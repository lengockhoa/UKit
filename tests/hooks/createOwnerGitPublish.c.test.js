// @test-size integration
// Owner-authorized publication: creation path and per-op scope negatives.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, CREATE_TAG, CREATE_COMMAND_BODY, FULLSTACK_TAG, tmp, git, runHook, transcript, user, assistant, bash, delegate, stage, commit, authAuditRows, useOwnerGitFixture } from '../helpers/ownerGitPublishFixture.js';

useOwnerGitFixture();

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
