// @test-size integration
// Owner-authorized publication: affirmative-order hardening, bounded transcript scan, delegation isolation.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, CREATE_TAG, CREATE_COMMAND_BODY, FULLSTACK_TAG, tmp, git, runHook, transcript, user, assistant, bash, delegate, stage, commit, authAuditRows, useOwnerGitFixture } from '../helpers/ownerGitPublishFixture.js';

useOwnerGitFixture();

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
