// @test-size integration
// Owner-authorized docs-only publication: grant semantics, staged scope, command purity, scope regression.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, CREATE_TAG, CREATE_COMMAND_BODY, FULLSTACK_TAG, tmp, git, runHook, transcript, user, assistant, bash, delegate, stage, commit, authAuditRows, useOwnerGitFixture } from '../helpers/ownerGitPublishFixture.js';

useOwnerGitFixture();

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
