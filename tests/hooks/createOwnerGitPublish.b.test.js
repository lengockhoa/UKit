// @test-size integration
// Owner-authorized publication: review hardening (grants, scope, fail-closed git reads).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, CREATE_TAG, CREATE_COMMAND_BODY, FULLSTACK_TAG, tmp, git, runHook, transcript, user, assistant, bash, delegate, stage, commit, authAuditRows, useOwnerGitFixture } from '../helpers/ownerGitPublishFixture.js';

useOwnerGitFixture();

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
