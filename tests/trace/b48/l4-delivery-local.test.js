// V5-02: what UKit itself adds to the delivery time, and the git processes taken out of it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inferAdhocWorktree, inferSessionWorktree, primaryCheckout } from '../../../template_project/.claude/ukit/runtime/safe-patch-core.mjs';
import { resolveHandoffRunRoot } from '../../../template_project/.claude/ukit/runtime/handoff-intent.mjs';

const REPO = path.resolve(import.meta.dirname, '../../..');
let S;
let repo;
let linked;
let env;
let log;
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const gitTop = (cwd) => fs.realpathSync(git(cwd, 'rev-parse', '--show-toplevel'));
const startMission = (root) => {
  fs.mkdirSync(path.join(root, '.ukit/storage/mission'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit/storage/mission/active.json'), JSON.stringify({ activeMissionId: `M-${(Date.now() - 60_000).toString(36)}abcd` }));
};
// Runs hooks as the host does and returns every git command line they started.
function gitCallsOf(event, hooks, payload, root = repo, extraEnv = {}) {
  fs.writeFileSync(log, '');
  const input = JSON.stringify({ session_id: 's-1', cwd: root, hook_event_name: event, ...payload });
  const r = spawnSync(process.execPath, [path.join(root, '.claude/ukit/runtime/hook-chain-runner.mjs'), '--emit-verdict', '-', ...hooks.map((h) => `${path.join(root, '.claude/hooks', h)}:20`)], { cwd: root, env: { ...env, CLAUDE_PROJECT_DIR: root, ...extraEnv }, input, encoding: 'utf8' });
  return { status: r.status, calls: fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) };
}

beforeAll(() => {
  S = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l4-delivery-')));
  repo = path.join(S, 'repo');
  linked = path.join(S, 'linked');
  log = path.join(S, 'git.log');
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'src/a.js'), 'export const a = 1;\n');
  // The hooks take their project from where they are installed.
  fs.cpSync(path.join(REPO, 'template_project/.claude'), path.join(repo, '.claude'), { recursive: true });
  git(repo, 'init', '-q');
  git(repo, 'config', 'user.email', 'a@example.invalid');
  git(repo, 'config', 'user.name', 't');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'one');
  startMission(repo);
  const real = execFileSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  fs.mkdirSync(path.join(S, 'bin'));
  fs.writeFileSync(path.join(S, 'bin/git'), `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nexec '${real}' "$@"\n`, { mode: 0o755 });
  env = { PATH: `${path.join(S, 'bin')}:${process.env.PATH}`, HOME: path.join(S, 'home'), CODEX_HOME: path.join(S, 'home/.codex'), TMPDIR: S };
  fs.mkdirSync(env.HOME);
});
afterAll(() => fs.rmSync(S, { recursive: true, force: true }));

describe('V5-02 the share of UKit in the delivery time', () => {
  it('V5-02:421 the edit hooks and the end of a turn start no git process to learn that the session sits in the primary checkout', () => {
    const edit = { tool_name: 'Edit', tool_use_id: 't1', tool_input: { file_path: path.join(repo, 'src/a.js'), old_string: 'a = 1', new_string: 'a = 1' } };
    const before = gitCallsOf('PreToolUse', ['pre-edit-backup.mjs'], edit);
    const after = gitCallsOf('PostToolUse', ['post-edit-verify.sh', 'record-execution.mjs'], { ...edit, tool_response: { success: true } });
    const bash = gitCallsOf('PostToolUse', ['record-execution.mjs'], { tool_name: 'Bash', tool_use_id: 't2', tool_input: { command: 'npm test' }, tool_response: { stdout: 'ok', stderr: '' } });
    const stop = gitCallsOf('Stop', ['completion-gate.sh'], { stop_hook_active: false });
    for (const r of [before, after, bash, stop]) {
      expect(r.status).toBe(0);
      expect(r.calls.filter((c) => /--git-common-dir|--git-dir|--show-toplevel|worktree list/.test(c))).toEqual([]);
    }
    // The hooks really ran and still ask git what only git knows.
    expect(bash.calls.some((c) => c.startsWith('diff HEAD'))).toBe(true);
    expect(stop.calls.some((c) => c === 'rev-parse HEAD')).toBe(true);
  });

  it('V5-02:421 the answer from the file system is the answer of git: primary checkout, subdirectory, linked worktree, nested project, override', () => {
    expect(primaryCheckout(repo)).toBe(gitTop(repo));
    expect(primaryCheckout(path.join(repo, 'src'))).toBe(gitTop(path.join(repo, 'src')));
    expect(primaryCheckout(S)).toBe(null);
    // A folder that only looks like a repository is not one.
    fs.mkdirSync(path.join(S, 'empty/.git'), { recursive: true });
    expect(primaryCheckout(path.join(S, 'empty'))).toBe(null);

    expect(inferSessionWorktree(repo, repo)).toBe(null);
    expect(inferAdhocWorktree(repo).reason).toBe('adhoc-none-created-during-mission');
    git(repo, 'worktree', 'add', '-q', linked);
    // The linked worktree keeps its full treatment by git.
    expect(primaryCheckout(linked)).toBe(null);
    expect(inferSessionWorktree(repo, linked)).toBe(linked);
    expect(inferSessionWorktree(repo, path.join(linked, 'src'))).toBe(linked);
    expect(inferSessionWorktree(repo, repo)).toBe(null);
    expect(inferAdhocWorktree(repo)).toMatchObject({ worktree: linked, reason: 'adhoc-created-during-mission' });
    expect(resolveHandoffRunRoot(repo, linked)).toBe(linked);
    expect(resolveHandoffRunRoot(repo, repo)).toBe(repo);
    // A project in a subdirectory of the repository is not the checkout itself.
    expect(resolveHandoffRunRoot(path.join(repo, 'src'), path.join(repo, 'src'))).toBe(repo);

    process.env.GIT_DIR = path.join(repo, '.git');
    try { expect(primaryCheckout(repo)).toBe(null); } finally { delete process.env.GIT_DIR; }
  });

  it('V5-02:421 the end of a session starts the recorded program once and writes the episode with it', () => {
    const pkg = path.join(S, 'cli');
    const seen = path.join(S, 'cli.log');
    fs.mkdirSync(path.join(pkg, 'bin'), { recursive: true });
    fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: '@ngockhoale/ukit', version: '9.9.9', type: 'commonjs' }));
    fs.writeFileSync(path.join(pkg, 'bin/ukit'), `require('fs').appendFileSync(${JSON.stringify(seen)}, process.argv.slice(2).join(' ') + ' ' + process.env.UKIT_SESSION_ID + '\\n');\n`);
    fs.writeFileSync(path.join(repo, '.ukit/storage/config.json'), JSON.stringify({ learning: { episodes: { autoWrite: true }, selfImprove: { enabled: false } } }));
    fs.writeFileSync(path.join(repo, '.ukit/storage/cli.json'), JSON.stringify({ node: process.execPath, bin: path.join(pkg, 'bin/ukit') }));
    const end = gitCallsOf('SessionEnd', ['session-episode.sh'], { reason: 'other' });
    expect(end.status).toBe(0);
    expect(fs.readFileSync(seen, 'utf8')).toBe('memory episode s-1\n');
  });
});
