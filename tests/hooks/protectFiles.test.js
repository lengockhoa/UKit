import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { evaluateFileGuard } from '../../template_project/.claude/hooks/protect-files.mjs';

const PROJECT_ROOT = path.resolve(process.cwd());
const HOOK = path.join(PROJECT_ROOT, 'tests', 'helpers', 'hook-cli', 'protect-files.mjs');

// TASK-223: decisions now exit 0 on the direct host — capture stderr on the
// success path too (execFileSync only exposes it on a thrown error).
function runHook(filePath, { env = process.env } = {}) {
  const result = spawnSync('node', [HOOK], {
    input: JSON.stringify({ tool_input: { file_path: filePath } }),
    encoding: 'utf8',
    env,
  });
  return {
    status: Number(result.status ?? 1),
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

describe('protect-files.sh', () => {
  it('blocks a protected edit with a structured user-visible decision', () => {
    const result = runHook('/project/.env');
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/BLOCKED/);
    expect(JSON.parse(result.stdout)).toMatchObject({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
      },
    });
    expect(result.stdout).not.toContain('/project/.env');
  });

  // jq is absent on stock macOS. Its absence must not silently turn this security
  // boundary into an exit-0 no-op.
  it('still blocks protected files when jq is unavailable', () => {
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-no-jq-'));
    try {
      const fakeJq = path.join(bin, 'jq');
      fs.writeFileSync(fakeJq, '#!/bin/sh\nexit 127\n');
      fs.chmodSync(fakeJq, 0o755);
      const result = runHook('/project/.env', { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
      expect(result.status).toBe(0);
      expect(result.stderr).toMatch(/BLOCKED/);
    } finally {
      fs.rmSync(bin, { recursive: true, force: true });
    }
  });

  it('allows the documented .env.example exception', () => {
    expect(runHook('/project/.env.example').status).toBe(0);
  });

  it('does not mistake source filenames containing .env for secret files', () => {
    expect(runHook('/project/src/types/.env.d.ts').status).toBe(0);
    expect(runHook('/project/src/app.envrc').status).toBe(0);
  });

  it('still blocks only real sensitive filename and directory components', () => {
    expect(runHook('/project/config/.env.local').status).toBe(0);
    expect(JSON.parse(runHook('/project/config/.env.local').stdout).hookSpecificOutput.permissionDecision).toBe('deny');
    expect(runHook('/project/src/node_modules/cache.json').status).toBe(0);
    expect(runHook('/project/not-node_modules/file.js').status).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// TASK-003: truncated payload salvage of tool_input.file_path. A complete
// recovered path gets the normal verdict; an incomplete/unrecoverable one
// emits `deny` — never `ask` (ask auto-approves under bypassPermissions).
// ---------------------------------------------------------------------------
describe('protect-files.sh — truncated payload salvage (TASK-003)', () => {
  const MIB = 1024 * 1024;
  const PAD = 'p'.repeat(3 * MIB);
  const truncatedInput = (prefix) => `${prefix},"pad":"${PAD}`;

  function runRaw(input) {
    const result = spawnSync('node', [HOOK], { input, encoding: 'utf8', timeout: 30000 });
    return {
      status: Number(result.status ?? 1),
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
    };
  }

  function decision(result) {
    const line = result.stdout.split('\n').find((l) => l.trim().startsWith('{'));
    try { return JSON.parse(line); } catch { return null; }
  }

  it('complete salvaged protected path (.env) -> deny verdict', () => {
    const input = truncatedInput(
      '{"tool_name":"Edit","tool_input":{"file_path":"/project/.env"}',
    );
    const result = runRaw(input);
    expect(result.status).toBe(0);
    expect(decision(result)?.hookSpecificOutput?.permissionDecision).toBe('deny');
  });

  it('complete salvaged benign path -> normal allow (silent exit 0)', () => {
    const input = truncatedInput(
      '{"tool_name":"Edit","tool_input":{"file_path":"/project/src/app.js"}',
    );
    const result = runRaw(input);
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('');
  });

  it('cut INSIDE the file_path string -> deny, not ask', () => {
    const input = truncatedInput(
      '{"tool_name":"Edit","tool_input":{"file_path":"/project/.en',
    );
    const result = runRaw(input);
    expect(result.status).toBe(0);
    expect(decision(result)?.hookSpecificOutput?.permissionDecision).toBe('deny');
    expect(result.stderr).toMatch(/BLOCKED/);
  });

  // Seen in a live session: a heredoc into the project's own bin/ was refused as if it were /bin/.
  it('a relative path is judged where it really lies: project bin/, etc/ and Library/ are ordinary, the system ones stay refused', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-relguard-'));
    const rule = (command, cwd = root) => evaluateFileGuard({ tool_name: 'Bash', tool_input: { command }, cwd }, { projectRoot: root })?.ruleId ?? 'allowed';
    try {
      for (const c of ["cat > bin/count.js <<'E'\nx\nE", 'echo x > bin/$f.js', 'rm Library/a.md', 'mv etc/a usr/b', "sed -i 's/a/b/' bin/a.js"]) expect(rule(c), c).toBe('allowed');
      for (const c of ['echo x > /bin/a', 'echo x > /etc/hosts', 'cd / && echo x > etc/hosts', 'cd /; rm "bin/$x"', 'echo x > C:\\\\Windows\\\\a']) expect(rule(c), c).toBe('FG-SYSTEM-PATH');
      for (const c of ['cd /usr && rm bin/ls', 'cd /private && rm etc/hosts', 'cd // && rm etc/hosts', 'cd -P / && rm etc/hosts', 'cd / >/dev/null && rm etc/hosts', 'cd / 2>&1; rm etc/hosts', 'pushd / && rm etc/hosts', '(cd /) ; rm etc/hosts', 'env -C / rm etc/hosts', `cd ${'../'.repeat(40)} && rm etc/hosts`, 'cd /tmp/.. && rm etc/hosts', 'R=/; cd $R && rm etc/hosts', 'cd /usr/local; (cd x); cd ..; rm bin/ls', 'while true; do cd ..; done; rm etc/hosts']) expect(rule(c), c).toBe('FG-SYSTEM-PATH');
      for (const c of ['cd build && rm bin/x', `cd "${root.replace(/\\/g, '/')}" && echo x > bin/a.js`, 'cd sub && cd .. && rm etc/a', 'cd /opt/other >/dev/null && rm bin/x']) expect(rule(c), c).toBe('allowed');
      for (const c of ["c''d /usr && rm bin/ls", 'c\\d /usr && rm bin/ls', 'env \\\n -C /usr rm bin/ls', 'if true; then rm /etc/hosts; fi', '{ rm /etc/hosts; }', 'if cd /usr; then rm bin/ls; fi', "bash -c 'cd /usr && rm bin/ls'", 'function f { rm /etc/hosts; }', 'sudo -u bob -D /usr rm bin/ls', 'cd - && rm bin/ls', 'cd && rm bin/ls']) expect(rule(c), c).toBe('FG-SYSTEM-PATH');
      for (const c of ['rm bin/cd.js', 'rm bin/tmp && cat docs/cd.md', 'git commit -m "ci/cd: tidy" && rm bin/tmp', 'cd "$PWD" && rm bin/x', 'cd build 2>&1 && rm bin/x', 'cd build >build.log && rm bin/x', 'cd build # go\nrm bin/x', 'env FOO=1 make -C build && rm bin/x', 'cd "$(git rev-parse --show-toplevel)" && rm bin/x', 'for f in a b; do rm bin/$f; done', 'if test -f bin/x; then rm bin/x; fi']) expect(rule(c), c).toBe('allowed');
      for (const c of ['sudo -u git -D /usr rm bin/ls', 'X=cd; $X /usr && rm bin/ls']) expect(rule(c), c).toBe('FG-SYSTEM-PATH');
      // A backslash before the line end is no continuation in a comment, a quoted heredoc or after another backslash.
      for (const before of ['echo ok # note \\\n', 'rm -rf build # old output \\\n', 'echo a\\\\\n', 'ls \\\\\n', "cat > notes.txt <<'EOF'\nC:\\tools\\\nEOF\n", "cat <<'EOF' > a.sh\ndocker run \\\nEOF\n", 'ls \\\n -la\n']) {
        expect(rule(`${before}rm .env`), before).toBe('FG-CRED-ENV');
        expect(rule(`${before}rm /etc/hosts`), before).toBe('FG-SYSTEM-PATH');
        expect(rule(`${before}cd /usr && rm bin/ls`), before).toBe('FG-SYSTEM-PATH');
        expect(rule(`${before}rm bin/x`), before).toBe('allowed');
      }
      if (process.platform !== 'win32') for (const c of ['echo x > etc/hosts', 'echo x > bin/$f']) expect(rule(c, '/'), c).toBe('FG-SYSTEM-PATH');
      expect([rule('echo x > bin/.env'), rule('echo x > config/id_rsa'), rule('echo x > bin/../.git/config')]).toEqual(['FG-CRED-ENV', 'FG-CRED-KEY', 'FG-GIT-INTERNAL']);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});

describe('a write is judged by the folder it stands in, not by one entered later', () => {
  const guard = (command) => evaluateFileGuard({ tool_name: 'Bash', tool_input: { command }, cwd: PROJECT_ROOT }, { projectRoot: PROJECT_ROOT })?.ruleId ?? null;
  it.each([
    'echo 1 > bin/a.js; cd / && node x', "mkdir -p bin && cat > bin/t.js <<'EOF'\nx\nEOF\ncd / && ls", 'echo 1 > a.csv && cd /etc',
    'for d in a b; do echo 1 > $d/x; done; cd /usr/share && ls', 'R=$PWD; cd / && node $R/b.js',
  ])('allowed: %s', (c) => { expect(guard(c)).toBeNull(); });
  it.each([
    'cd /etc && echo 1 > hosts', 'cd /; echo 1 > etc/hosts', 'echo 1 > a; cd /; echo 1 > etc/hosts', 'echo 1 > a # it is\ncd /etc\necho 1 > hosts',
    'for i in 1 2; do echo 1 > hosts; cd /etc; done', 'for i in 1; do cd /etc; echo 1 > hosts; done', 'for i in 1 2; do echo done; echo 1 > hosts; cd /etc; done', 'for i in 1 2; do cd etc; echo 1 > hosts; cd /; done',
    'f(){ echo 1 > hosts; }; cd /etc; f', 'repeat 2 { echo 1 > hosts; cd /etc }', "echo 'a; cd /' > b/x; cd /tmp; cd /etc; tee hosts", 'cd /etc; cd -; echo 1 > hosts', "echo 1 > a; sh -c 'cd /etc; echo 1 > hosts'",
    `${Array.from({ length: 70 }, (_, i) => `echo 1 > f${i}`).join('; ')}; echo 1 > /etc/hosts`,
  ])('refused: %s', (c) => { expect(guard(c)).toBe('FG-SYSTEM-PATH'); });
  it.each(['cd ~/.ssh && rm known_hosts', 'cd ~ && rm .ssh/known_hosts', 'cd $HOME/.ssh; echo 1 > config', 'for i in 1; do cd ~/.ssh; rm config; done'])('a folder under the home folder is known: %s', (c) => { expect(guard(c)).toBe('FG-CRED-STORE'); });
  it.each(['trap "rm HEAD" EXIT; cd .git', "trap -- 'cd .git; rm HEAD' EXIT"])('what a trap runs is judged: %s', (c) => { expect(guard(c)).toBe('FG-GIT-INTERNAL'); });
  it.each(['cd ~/work && rm etc/notes.txt', 'trap \'rm -rf "$tmp"\' EXIT; cd src && echo 1 > a.js', 'trap - EXIT; rm a.js', 'cd ~ && ls'])('an ordinary write stays allowed: %s', (c) => { expect(guard(c)).toBeNull(); });
  it('a long command that changes folder often is judged with few disk reads', () => {
    const c = Array.from({ length: 20 }, (_, i) => `cd sub${i}\n${Array.from({ length: 30 }, (_, j) => `echo 1 > f${i}_${j}`).join('\n')}`).join('\n');
    const real = vi.spyOn(fs.realpathSync, 'native'); const read = vi.spyOn(fs, 'readFileSync');
    try { expect(guard(c)).toBeNull(); expect(read.mock.calls.length).toBeLessThan(5); expect(real.mock.calls.length).toBeLessThan(3000); } finally { real.mockRestore(); read.mockRestore(); }
    expect(guard(`${c}\ncd /etc\necho 1 > hosts`)).toBe('FG-SYSTEM-PATH');
  });
});
