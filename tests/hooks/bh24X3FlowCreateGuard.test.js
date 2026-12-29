import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const HOOK = path.resolve('template_project/.claude/hooks/handoff-model-guard.sh');
let dir;
let transcript;
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-x3-guard-')));
  for (const d of ['docs', 'src', '.ukit/storage']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  const user = (content) => JSON.stringify({ type: 'user', sessionId: 's1', message: { role: 'user', content } });
  transcript = path.join(dir, 't.jsonl');
  fs.writeFileSync(transcript, `${user('<command-name>/ukit:handoff-create</command-name>')}\n${user('commit the docs')}\n`);
});
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

const run = (tool_name, tool_input, cwd = dir) => {
  const env = { ...process.env, HOME: dir, USERPROFILE: dir, CLAUDE_PROJECT_DIR: dir, UKIT_HOOK_DEADLINE_MS: '30000' };
  delete env.UKIT_TIER_OVERRIDE;
  return spawnSync('bash', [HOOK], { cwd: dir, env, encoding: 'utf8', input: JSON.stringify({ session_id: 's1', transcript_path: transcript, cwd, tool_name, tool_input }) }).status;
};
const bash = (command, cwd) => run('Bash', { command }, cwd);
const git = (cwd, ...a) => { const r = spawnSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr); };

describe('create-scope guard: shell parts of interpreter commands, worktree commits, BOM config', () => {
  it.each([
    'jq -n --arg v "$(touch src/x.js)" \'$v\'',
    'jq -n --arg v "`rm docs/a.md`" \'$v\'',
    'node -p "$(touch "src/x.js")"',
    'jq -n "$(echo 1 > "src/x")"',
    'python3 - <<EOF\nprint("$(rm docs/a.md)")\nEOF',
    'node -p "$(echo ")" > src/x)"',
    'node -p "$(echo $(rm docs/a.md))"',
    'node -p "$((1 + $(rm docs/a.md)))"',
    'node -p "$(echo \')\'; rm docs/a.md)"',
    'node -p "$(rm docs/a.md"',
    'node -p "$(case a in a) touch f;; esac)"',
    'node -p "$(echo hi # )\ntouch f)"',
    'node - <<EOF\nconsole.log("$(git rev-parse HEAD)")\nEOF\ntouch src/x.js',
    'python3 - <<EOF\nprint("$(date)")\nEOF\npatch -p1',
    'node - <<EOF\nconsole.log("$(date)")\nEOF\ncurl -o f http://127.0.0.1/',
    'node - <<EOF\nconsole.log("$(date)")\nEOF\nawk -i inplace 1 f',
  ])('blocks a write the shell runs before the interpreter: %s', (command) => {
    expect(bash(command)).toBe(2);
  });

  it.each([
    'jq -n --arg v "$(git rev-parse HEAD)" \'$v\'',
    'jq -n --argjson v "$((3 > 2))" \'$v\'',
    'node -p "\\$(1 > 2)"',
    "node -p '`rm`'",
    'python3 -c "print(3 > 2)"',
    "python3 - <<'EOF'\nprint('$(rm x)')\nEOF",
    'node -e "const r=\'$(git rev-parse HEAD)\'; console.log(r.length>3)"',
    'jq "select(.t == \\"$(date +%F)\\" and .n > 3)" x.json',
    'python3 -c "n=int(\'$(wc -l < a.txt)\'); print(n > 3)"',
    'node -e "const r=\'$(echo $(git rev-parse HEAD))\'; console.log(r.length>3)"',
    'python3 - <<EOF\nn = $(wc -l < a.txt)\nprint(n > 3)\nEOF',
    'node - <<EOF\nconsole.log("$(git rev-parse HEAD)" > 3)\nEOF\ngit status',
  ])('still allows a read-only command: %s', (command) => {
    expect(bash(command)).toBe(0);
  });

  it('checks the staged files of the checkout the commit runs in', () => {
    const wt = path.join(dir, '.worktrees', 'w1');
    git(dir, 'init', '-q'); git(dir, 'commit', '-q', '--allow-empty', '-m', 'init'); git(dir, 'worktree', 'add', '-q', '-b', 'w1', wt);
    fs.writeFileSync(path.join(dir, 'docs/a.md'), 'a'); git(dir, 'add', 'docs/a.md');
    fs.writeFileSync(path.join(wt, 'app.js'), 'x'); git(wt, 'add', 'app.js');
    expect(bash('git commit -m x')).toBe(0);
    expect(bash('git commit -m x', wt)).toBe(2);
    // omp names the folder in the tool input, absolute or relative to the session folder
    for (const cwd of [wt, '.worktrees/w1']) expect(run('Bash', { command: 'git commit -m x', cwd })).toBe(2);
    git(wt, 'reset', '-q'); git(dir, 'reset', '-q');
    fs.mkdirSync(path.join(wt, 'docs')); fs.writeFileSync(path.join(wt, 'docs/b.md'), 'b'); git(wt, 'add', 'docs/b.md');
    expect(bash('git commit -m x', wt)).toBe(0);
  });

  it('reads the switch from a config.json saved with a BOM', () => {
    const write = { file_path: path.join(dir, 'src/a.js'), content: 'x' };
    expect(run('Write', write)).toBe(2);
    fs.writeFileSync(path.join(dir, '.ukit/storage/config.json'), '\uFEFF{"handoff":{"createScopeGuard":false}}');
    expect(run('Write', write)).toBe(0);
  });
});
