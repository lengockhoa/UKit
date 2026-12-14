import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { spawnSync } from 'node:child_process';

import {
  runHookProcess,
  resolveHookCommand,
  resolveWindowsBash,
  toBashPath,
  SPAWN_UNAVAILABLE_CODES,
} from '../../template_project/.claude/ukit/runtime/hook-process.mjs';

const tempRoots = [];

function makeTempRoot() {
  // realpath: on macOS os.tmpdir() sits behind a /var -> /private/var symlink.
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-hook-winbash-')));
  tempRoots.push(dir);
  return dir;
}

afterEach(() => {
  while (tempRoots.length) {
    fs.rmSync(tempRoots.pop(), { recursive: true, force: true });
  }
});

const GIT_BASH = 'C:\\Program Files\\Git\\bin\\bash.exe';

describe('handoff model guard Windows fallback', () => {
  const payload = { tool_name: 'Edit', transcript_path: String.raw`C:\User Files\session.jsonl`, tool_input: { file_path: 'src/a.js' } };

  it('runs the full guard through Bash for a Windows transcript', async () => {
    const projectRoot = makeTempRoot();
    const { runHook, needsFullCheck } = await import('../../template_project/.claude/hooks/handoff-model-guard.mjs');
    expect(await needsFullCheck(JSON.stringify(payload), projectRoot)).toBe(true);
    const result = await runHook({ payload, projectRoot, env: { UKIT_HOOK_SHELL_PLATFORM: 'win32', UKIT_BASH_BIN: process.platform === 'win32' ? resolveWindowsBash() : '/bin/bash' } });
    expect(result.code, result.stderr).toBe(0);
  });

  it('uses the configured Windows launcher and fails closed when it cannot start', async () => {
    const projectRoot = makeTempRoot();
    const { runHook } = await import('../../template_project/.claude/hooks/handoff-model-guard.mjs');
    const result = await runHook({ payload, projectRoot, env: { UKIT_HOOK_SHELL_PLATFORM: 'win32', UKIT_BASH_BIN: path.join(projectRoot, 'Missing Git', 'bin', 'bash.exe') } });
    expect(result.code).toBe(2);
    expect(result.stderr).toMatch(/Missing Git.*failing closed/);
  });
});

describe('resolveHookCommand / resolveWindowsBash', () => {
  it('win32 .sh resolves to default Git bash with forward-slash path', () => {
    const result = resolveHookCommand('C:\\proj\\.claude\\hooks\\protect-files.sh', {
      platform: 'win32',
      env: {},
      exists: (p) => p === GIT_BASH,
    });
    expect(result).toEqual({
      command: GIT_BASH,
      args: ['C:/proj/.claude/hooks/protect-files.sh'],
      viaBash: true,
    });
  });

  it('POSIX platforms spawn the script directly', () => {
    for (const platform of ['darwin', 'linux']) {
      const exists = vi.fn(() => true);
      const result = resolveHookCommand('/p/.claude/hooks/x.sh', { platform, env: {}, exists });
      expect(result).toEqual({ command: '/p/.claude/hooks/x.sh', args: [], viaBash: false });
      expect(exists).toHaveBeenCalledTimes(0);
    }
  });

  it('absolute UKIT_BASH_BIN wins verbatim; relative is ignored; CLAUDE_CODE_GIT_BASH_PATH only when it exists', () => {
    expect(
      resolveWindowsBash({
        env: { UKIT_BASH_BIN: 'D:\\tools\\bash.exe', CLAUDE_CODE_GIT_BASH_PATH: 'E:\\g\\bash.exe' },
        exists: () => false,
      }),
    ).toBe('D:\\tools\\bash.exe');
    expect(
      resolveWindowsBash({
        env: { UKIT_BASH_BIN: 'bash.exe', CLAUDE_CODE_GIT_BASH_PATH: 'E:\\g\\bash.exe' },
        exists: (p) => p === 'E:\\g\\bash.exe',
      }),
    ).toBe('E:\\g\\bash.exe');
    expect(
      resolveWindowsBash({
        env: { CLAUDE_CODE_GIT_BASH_PATH: 'E:\\g\\bash.exe' },
        exists: () => false,
      }),
    ).toBeNull();
  });

  it('probe order: CLAUDE_CODE_GIT_BASH_PATH, Program Files, Program Files (x86), LOCALAPPDATA, then PATH entries in order', () => {
    const exists = vi.fn(() => false);
    const env = {
      CLAUDE_CODE_GIT_BASH_PATH: 'E:\\g\\bash.exe',
      LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local',
      PATH: 'D:\\a;D:\\b',
    };
    expect(resolveWindowsBash({ env, exists })).toBeNull();
    expect(exists.mock.calls.map((c) => c[0])).toEqual([
      'E:\\g\\bash.exe',
      'C:\\Program Files\\Git\\bin\\bash.exe',
      'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
      'C:\\Users\\u\\AppData\\Local\\Programs\\Git\\bin\\bash.exe',
      'D:\\a\\bash.exe',
      'D:\\b\\bash.exe',
    ]);

    const exists2 = vi.fn(() => false);
    const { LOCALAPPDATA, ...noLocal } = env;
    expect(LOCALAPPDATA).toBeTruthy();
    expect(resolveWindowsBash({ env: noLocal, exists: exists2 })).toBeNull();
    expect(exists2.mock.calls.map((c) => c[0])).toEqual([
      'E:\\g\\bash.exe',
      'C:\\Program Files\\Git\\bin\\bash.exe',
      'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
      'D:\\a\\bash.exe',
      'D:\\b\\bash.exe',
    ]);
  });

  it('PATH scan skips System32, WindowsApps, empty and relative entries', () => {
    const exists = vi.fn((p) => !p.startsWith('C:\\Program Files'));
    const result = resolveWindowsBash({
      env: {
        SystemRoot: 'C:\\Windows',
        Path: 'C:\\WINDOWS\\system32\\;C:\\Users\\u\\AppData\\Local\\Microsoft\\WindowsApps;.;;tools\\bin;"D:\\msys64\\usr\\bin"',
      },
      exists,
    });
    expect(result).toBe('D:\\msys64\\usr\\bin\\bash.exe');
    for (const [candidate] of exists.mock.calls) {
      expect(candidate.toLowerCase()).not.toContain('system32');
      expect(candidate.toLowerCase()).not.toContain('windowsapps');
      expect(candidate.startsWith('.')).toBe(false);
      expect(candidate.startsWith('tools\\')).toBe(false);
    }
  });

  it('PATH scan skips System32 written with forward slashes or mixed case', () => {
    const exists = vi.fn((p) => !p.startsWith('C:\\Program Files'));
    const result = resolveWindowsBash({
      env: { SystemRoot: 'C:\\Windows', Path: 'C:/Windows/System32;c:/WINDOWS/SYSTEM32/;D:\\msys64\\usr\\bin' },
      exists,
    });
    expect(result).toBe('D:\\msys64\\usr\\bin\\bash.exe');
    for (const [candidate] of exists.mock.calls) {
      expect(candidate.toLowerCase()).not.toContain('system32');
    }
  });

  it('a cwd or relative bash.exe is never returned; nothing found -> null', () => {
    const exists = (p) => !path.win32.isAbsolute(p) || p === 'bash.exe';
    expect(resolveWindowsBash({ env: { PATH: '.;bin' }, exists })).toBeNull();
    const result = resolveHookCommand('C:\\p\\.claude\\hooks\\x.sh', {
      platform: 'win32',
      env: { PATH: '.;bin' },
      exists,
    });
    expect(result).toEqual({ command: null, args: ['C:/p/.claude/hooks/x.sh'], viaBash: true });
    expect(result.command).not.toBe('bash');
  });

  it('throwing exists, non-.sh, upper-case .SH, non-string path never throw', () => {
    const exists = () => {
      throw new Error('boom');
    };
    expect(resolveWindowsBash({ env: { PATH: 'D:\\a' }, exists })).toBeNull();
    expect(
      resolveHookCommand('C:\\h\\hook.js', { platform: 'win32', env: {}, exists: () => true }),
    ).toEqual({ command: 'C:\\h\\hook.js', args: [], viaBash: false });
    const upper = resolveHookCommand('C:\\h\\GATE.SH', {
      platform: 'win32',
      env: {},
      exists: () => false,
    });
    expect(upper.viaBash).toBe(true);
    expect(upper.args).toEqual(['C:/h/GATE.SH']);
    expect(resolveHookCommand(undefined, { platform: 'win32' })).toEqual({
      command: '',
      args: [],
      viaBash: false,
    });
  });

  it('UKIT_HOOK_SHELL_PLATFORM env selects the platform when none is passed', () => {
    expect(
      resolveHookCommand('C:\\a\\b.sh', {
        env: { UKIT_HOOK_SHELL_PLATFORM: 'win32', UKIT_BASH_BIN: '/bin/bash' },
      }),
    ).toEqual({ command: '/bin/bash', args: ['C:/a/b.sh'], viaBash: true });
    // Explicit non-win32 value: an empty env falls back to the host platform (win32 on Windows CI).
    expect(resolveHookCommand('C:\\a\\b.sh', { env: { UKIT_HOOK_SHELL_PLATFORM: 'linux' } })).toEqual({
      command: 'C:\\a\\b.sh',
      args: [],
      viaBash: false,
    });
  });
});

function makeFakeChild() {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.pid = 4242;
  child.exitCode = null;
  child.signalCode = null;
  child.kill = () => true;
  return child;
}

describe('runHookProcess spawn-failure signal', () => {
  it('spawnImpl that throws synchronously reports spawnFailed', async () => {
    const result = await runHookProcess({
      command: 'x',
      spawnImpl: () => {
        throw Object.assign(new Error('bad'), { code: 'EINVAL' });
      },
    });
    expect(result).toMatchObject({
      code: 1,
      failureKind: 'error',
      spawnFailed: true,
      errorCode: 'EINVAL',
    });
  });

  it('nonexistent launcher binary reports spawnFailed ENOENT', async () => {
    const tmp = makeTempRoot();
    const result = await runHookProcess({
      command: path.join(tmp, 'no-such-bash'),
      args: ['x.sh'],
    });
    expect(result).toMatchObject({
      code: 1,
      failureKind: 'error',
      spawnFailed: true,
      errorCode: 'ENOENT',
    });
  });

  it("'error' after 'spawn' is NOT a spawn failure", async () => {
    const child = makeFakeChild();
    const promise = runHookProcess({ command: 'x', spawnImpl: () => child });
    process.nextTick(() => {
      child.emit('spawn');
      child.emit('error', Object.assign(new Error('pipe'), { code: 'EPIPE' }));
    });
    const result = await promise;
    expect(result.spawnFailed).toBe(false);
    expect(result.errorCode).toBe('EPIPE');
    expect(result.failureKind).toBe('error');
  });

  it('normal exit keeps the legacy result shape', async () => {
    const tmp = makeTempRoot();
    const script = path.join(tmp, 'ok.sh');
    fs.writeFileSync(script, '#!/bin/sh\nprintf ok\nexit 0\n', { mode: 0o755 });
    // Windows cannot exec a .sh directly (EFTYPE): launch exactly as production does.
    const launch = resolveHookCommand(script);
    const result = await runHookProcess({ command: launch.command, args: launch.args });
    expect(result).toMatchObject({
      code: 0,
      stdout: 'ok',
      failureKind: 'none',
      spawnFailed: false,
      errorCode: null,
    });
  });

  it('bash-launched non-executable script keeps $0/HOOK_DIR and exit code', async () => {
    const tmp = makeTempRoot();
    const hooksDir = path.join(tmp, 'hooks');
    fs.mkdirSync(hooksDir);
    const script = path.join(hooksDir, 'gate.sh');
    fs.writeFileSync(
      script,
      'HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"; printf \'%s\' "$HOOK_DIR"; exit 2\n',
      { mode: 0o644 },
    );
    const result = await runHookProcess({ command: 'bash', args: [toBashPath(script)] });
    expect(result.code).toBe(2);
    if (process.platform === 'win32') {
      // Git Bash prints MSYS paths (/tmp/..., /c/...); map back to a native path before comparing.
      const msys = result.stdout.trim();
      const native = spawnSync('cygpath', ['-w', msys], { encoding: 'utf8' }).stdout.trim() || msys;
      expect(fs.realpathSync.native(native).toLowerCase()).toBe(fs.realpathSync.native(hooksDir).toLowerCase());
    } else {
      expect(result.stdout).toBe(fs.realpathSync(hooksDir));
    }
    expect(result.failureKind).toBe('none');
    expect(result.spawnFailed).toBe(false);
  });

  it('SPAWN_UNAVAILABLE_CODES is exactly the launcher-failure class', () => {
    expect([...SPAWN_UNAVAILABLE_CODES].sort()).toEqual([
      'EACCES',
      'EFTYPE',
      'EINVAL',
      'ENOENT',
      'ENOEXEC',
      'EPERM',
    ]);
    expect(SPAWN_UNAVAILABLE_CODES.has('EMFILE')).toBe(false);
    expect(SPAWN_UNAVAILABLE_CODES.has('EAGAIN')).toBe(false);
  });
});
