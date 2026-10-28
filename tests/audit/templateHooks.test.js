// TASK-011 audit suite — shipped hooks (template_project/.claude/hooks).
// Spec cases 1–6 from docs/AI_HANDOFF/tasks/TASK-011.md §Test Cases plus one
// regression test per defect fixed during the audit (D1–D10, see Executor Report).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const PROJECT_ROOT = path.resolve(process.cwd());
const HOOKS_DIR = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks');
const BLOCK_DANGEROUS_SH = path.join(HOOKS_DIR, 'block-dangerous.sh');
const BLOCK_DANGEROUS_MJS = path.join(HOOKS_DIR, 'block-dangerous.mjs');
const SENSITIVE_SH = path.join(HOOKS_DIR, 'sensitive-data-guard.sh');
const SENSITIVE_MJS = path.join(HOOKS_DIR, 'sensitive-data-guard.mjs');
const RECORD_EXEC_MJS = path.join(HOOKS_DIR, 'record-execution.mjs');

const SH_HOOKS = fs.readdirSync(HOOKS_DIR).filter((f) => f.endsWith('.sh')).sort();

let tmpDir;
beforeEach(async () => {
  tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-t011-'));
});
afterEach(async () => {
  await fsp.rm(tmpDir, { recursive: true, force: true });
});

function runHookFile(hookPath, { input = '', env = {}, cwd = tmpDir, timeout = 30000 } = {}) {
  const result = spawnSync('bash', [hookPath], {
    input,
    encoding: 'utf8',
    cwd,
    env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir, ...env },
    timeout,
    killSignal: 'SIGKILL',
  });
  return {
    status: result.status,
    timedOut: result.error?.code === 'ETIMEDOUT' || result.signal === 'SIGKILL',
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

// Held-open stdin: the producer never closes the pipe. The hook must still
// terminate inside its own staging/deadline budget.
function runHookHeldStdin(hookPath, { env = {}, holdMs = 60000, killAfterMs = 20000 } = {}) {
  return new Promise((resolve) => {
    const child = spawn('bash', [hookPath], {
      env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir, ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    const killer = setTimeout(() => {
      clearTimeout(stdinCloser);
      try { child.kill('SIGKILL'); } catch {}
      resolve({ status: null, timedOut: true, stdout, stderr });
    }, killAfterMs);
    child.on('close', (code) => {
      clearTimeout(stdinCloser);
      clearTimeout(killer);
      resolve({ status: code, timedOut: false, stdout, stderr });
    });
    child.on('error', () => {
      clearTimeout(stdinCloser);
      clearTimeout(killer);
      resolve({ status: null, timedOut: true, stdout, stderr });
    });
    // Never end stdin — the stall is the fixture.
    const stdinCloser = setTimeout(() => { try { child.stdin.end(); } catch {} }, holdMs);
  });
}

async function runBlockDangerousModule(command, { env = {}, payloadText } = {}) {
  const mod = await import(pathToFileURL(BLOCK_DANGEROUS_MJS).href);
  const payload = payloadText === undefined ? { tool_name: 'Bash', tool_input: { command } } : null;
  return mod.runHook({
    payload: payload ?? {},
    payloadText: payloadText ?? JSON.stringify(payload),
    projectRoot: tmpDir,
    env,
    deadlineMs: 3000,
    signal: new AbortController().signal,
  });
}

async function runSensitiveModule(payload, { env = {} } = {}) {
  const mod = await import(pathToFileURL(SENSITIVE_MJS).href);
  return mod.runHook({
    payload,
    payloadText: JSON.stringify(payload),
    projectRoot: tmpDir,
    env,
    deadlineMs: 5000,
    signal: new AbortController().signal,
  });
}

// ---------------------------------------------------------------- spec case 1
describe('spec case 1 — block-dangerous .sh/.mjs twins agree', () => {
  it('both twins block a dangerous command identically', async () => {
    const sh = runHookFile(BLOCK_DANGEROUS_SH, {
      input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'rm -rf /' } }),
    });
    const mjs = await runBlockDangerousModule('rm -rf /');
    expect({ code: mjs.code, stdout: mjs.stdout, stderr: mjs.stderr }).toEqual({
      code: sh.status,
      stdout: sh.stdout,
      stderr: sh.stderr,
    });
    expect(sh.stdout).toContain('"permissionDecision"');
  });

  it('both twins allow a safe command identically', async () => {
    const sh = runHookFile(BLOCK_DANGEROUS_SH, {
      input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'ls' } }),
    });
    const mjs = await runBlockDangerousModule('ls');
    expect({ code: mjs.code, stdout: mjs.stdout, stderr: mjs.stderr }).toEqual({
      code: sh.status,
      stdout: sh.stdout,
      stderr: sh.stderr,
    });
    expect(sh.status).toBe(0);
    expect(sh.stdout.trim()).toBe('');
  });
});

// ---------------------------------------------------------------- spec case 2
describe('spec case 2 — sensitive-data-guard blocks secrets without echoing them', () => {
  const SECRET = `sk_live_${'4eC39HiyLyjWijnajMigCwTS'}`;

  it('module: prompt containing a token-shaped secret is blocked, value never echoed', async () => {
    const verdict = await runSensitiveModule({
      hook_event_name: 'UserPromptSubmit',
      prompt: `please use this key ${SECRET} in the request`,
    });
    expect(verdict.code).toBe(2);
    expect(verdict.stdout).not.toContain(SECRET);
    expect(verdict.stderr).not.toContain(SECRET);
    expect(verdict.stderr).toMatch(/BLOCKED/);
  });

  it('shell wrapper: same block, no secret bytes in output', () => {
    const result = runHookFile(SENSITIVE_SH, {
      input: JSON.stringify({
        hook_event_name: 'UserPromptSubmit',
        prompt: `key: ${SECRET}`,
      }),
    });
    expect(result.status).toBe(2);
    expect(result.stdout).not.toContain(SECRET);
    expect(result.stderr).not.toContain(SECRET);
  });
});

// ---------------------------------------------------------------- spec case 3
describe('spec case 3 — every .sh hook terminates on stalled stdin', () => {
  it('no hook hangs when the producer never closes the pipe', async () => {
    const results = await Promise.all(
      SH_HOOKS.map(async (name) => {
        const result = await runHookHeldStdin(path.join(HOOKS_DIR, name), {
          env: { UKIT_HOOK_STAGE_MS: '300', UKIT_HOOK_DEADLINE_MS: '500' },
          killAfterMs: 20000,
        });
        return { name, ...result };
      }),
    );
    for (const r of results) {
      expect(r.timedOut, `${r.name} hung on stalled stdin`).toBe(false);
      expect(r.status === 0 || r.status === 2, `${r.name} exited ${r.status}`).toBe(true);
    }
  }, 60000);
});

// ---------------------------------------------------------------- spec case 4
describe('spec case 4 — malformed JSON on stdin degrades, never crashes', () => {
  it('every .sh hook handles {broken input with a defined exit', async () => {
    const results = await Promise.all(
      SH_HOOKS.map(async (name) => {
        const result = await runHookFile(path.join(HOOKS_DIR, name), {
          input: '{broken',
          env: { UKIT_HOOK_STAGE_MS: '300', UKIT_HOOK_DEADLINE_MS: '800' },
          timeout: 20000,
        });
        return { name, ...result };
      }),
    );
    for (const r of results) {
      expect(r.timedOut, `${r.name} hung on malformed input`).toBe(false);
      expect(r.status === 0 || r.status === 2, `${r.name} exited ${r.status} on malformed input`).toBe(true);
    }
  }, 90000);
});

// ---------------------------------------------------------------- spec case 5
describe('spec case 5 — no dangling references in shipped hook content', () => {
  it('session-start.md referenced docs exist in the template', () => {
    const content = fs.readFileSync(path.join(HOOKS_DIR, 'session-start.md'), 'utf8');
    for (const doc of content.match(/docs\/[A-Z_]+\.md/g) ?? []) {
      expect(
        fs.existsSync(path.join(PROJECT_ROOT, 'template_project', doc)),
        `session-start.md references missing ${doc}`,
      ).toBe(true);
    }
  });

  it('every runtime/index path referenced by hook sources exists', () => {
    const missing = [];
    for (const name of fs.readdirSync(HOOKS_DIR)) {
      const text = fs.readFileSync(path.join(HOOKS_DIR, name), 'utf8');
      const refs = new Set();
      for (const m of text.matchAll(/\.\.\/ukit\/(runtime|index)\/([A-Za-z0-9._-]+\.mjs)/g)) {
        refs.add(path.join('ukit', m[1], m[2]));
      }
      for (const m of text.matchAll(/\.claude\/ukit\/(runtime|index)\/([A-Za-z0-9._-]+\.mjs)/g)) {
        refs.add(path.join('ukit', m[1], m[2]));
      }
      for (const rel of refs) {
        if (!fs.existsSync(path.join(PROJECT_ROOT, 'template_project', '.claude', rel))) {
          missing.push(`${name} -> ${rel}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});

// ------------------------------------------------------- audit regressions
describe('D1 — block-dangerous.mjs CLI deadline fails closed (not silent exit 0)', () => {
  it('a wedged scan emits the timeout refusal and exits 2', async () => {
    // A preload delays fs.promises.readFile past the deadline, so the timer
    // path is the only one that can run — deterministic, no races. (A blocked
    // syscall like a FIFO open would park the threadpool and stall exit
    // entirely — the host timeout is the documented backstop for that class.)
    const preload = path.join(tmpDir, 'slow-readfile.cjs');
    await fsp.writeFile(preload, `
const fs = require('fs');
const orig = fs.promises.readFile.bind(fs.promises);
fs.promises.readFile = (...a) => new Promise((r) => setTimeout(r, 5000)).then(() => orig(...a));
`);
    const inputFile = path.join(tmpDir, 'input.json');
    await fsp.writeFile(inputFile, JSON.stringify({ tool_input: { command: 'rm -rf /' } }));
    const result = spawnSync(process.execPath, [BLOCK_DANGEROUS_MJS], {
      encoding: 'utf8',
      timeout: 15000,
      killSignal: 'SIGKILL',
      env: {
        ...process.env,
        NODE_OPTIONS: `--require ${preload}`,
        INPUT_FILE: inputFile,
        PROJECT_ROOT: tmpDir,
        UKIT_HOOK_DEADLINE_MS: '300',
      },
    });
    expect(result.status).toBe(2);
    expect(result.stdout).toContain('timed out before finishing its scan');
    expect(result.stderr).toMatch(/BLOCKED/);
  });
});

describe('D2 — record-execution.mjs honors UKIT_HOOK_DEADLINE_MS', () => {
  it('a wedged payload read exits inside the deadline with the loud failure line', async () => {
    const preload = path.join(tmpDir, 'slow-readfile.cjs');
    await fsp.writeFile(preload, `
const fs = require('fs');
const orig = fs.promises.readFile.bind(fs.promises);
fs.promises.readFile = (...a) => new Promise((r) => setTimeout(r, 5000)).then(() => orig(...a));
`);
    const inputFile = path.join(tmpDir, 'input.json');
    await fsp.writeFile(inputFile, JSON.stringify({ tool_name: 'Bash' }));
    const startedAt = Date.now();
    const result = spawnSync(process.execPath, [RECORD_EXEC_MJS], {
      encoding: 'utf8',
      timeout: 20000,
      killSignal: 'SIGKILL',
      env: {
        ...process.env,
        NODE_OPTIONS: `--require ${preload}`,
        INPUT_FILE: inputFile,
        PROJECT_ROOT: tmpDir,
        UKIT_HOOK_DEADLINE_MS: '400',
      },
    });
    // Pre-fix: no deadline arm at all — the delayed read pends ~5s.
    expect(Date.now() - startedAt).toBeLessThan(4000);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('runtime script failed');
  });
});

describe('D3 — session-episode.sh honors UKIT_HOOK_STAGE_MS for the stdin watchdog', () => {
  it('a held-open stdin is cut at the configured stage budget, not a hardcoded 2s', async () => {
    // Gate ON so the staging path is reached: autoWrite=true + a fake `ukit`.
    const projectRoot = path.join(tmpDir, 'proj');
    const binDir = path.join(tmpDir, 'bin');
    await fsp.mkdir(path.join(projectRoot, '.ukit', 'storage'), { recursive: true });
    await fsp.mkdir(binDir, { recursive: true });
    await fsp.writeFile(
      path.join(projectRoot, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ learning: { episodes: { autoWrite: true } } }),
    );
    const fakeUkit = path.join(binDir, 'ukit');
    await fsp.writeFile(fakeUkit, '#!/bin/bash\nexit 0\n', { mode: 0o755 });

    // Observe the real watchdog delay without conflating it with Node startup
    // and telemetry latency under the full suite's concurrent process load.
    const sleepLog = path.join(tmpDir, 'sleep-args');
    await fsp.writeFile(path.join(binDir, 'sleep'),
      '#!/bin/bash\nprintf "%s\\n" "$1" >> "$UKIT_TEST_SLEEP_LOG"\nexec /bin/sleep "$@"\n',
      { mode: 0o755 });
    const result = await runHookHeldStdin(path.join(HOOKS_DIR, 'session-episode.sh'), {
      env: {
        CLAUDE_PROJECT_DIR: projectRoot,
        PATH: `${binDir}:${process.env.PATH}`,
        UKIT_HOOK_STAGE_MS: '300',
        UKIT_TEST_SLEEP_LOG: sleepLog,
      },
      holdMs: 60000,
      killAfterMs: 15000,
    });
    expect(result.timedOut).toBe(false);
    expect(result.status).toBe(0);
    // A hardcoded 2s watchdog fails even on an otherwise idle machine.
    expect((await fsp.readFile(sleepLog, 'utf8')).trim().split('\n')).toContain('0.300');
  });
});

describe('D4 — handoff-model-guard.sh announces a node crash (fail-open parity)', () => {
  it('a dead node runtime emits a systemMessage and exits 0, not a silent exit 1', () => {
    const result = runHookFile(path.join(HOOKS_DIR, 'handoff-model-guard.sh'), {
      input: JSON.stringify({
        tool_name: 'Write',
        tool_input: { file_path: path.join(tmpDir, 'docs', 'AI_HANDOFF', 'tasks', 'TASK-001.md'), content: 'x' },
      }),
      env: { NODE_OPTIONS: '--require /nonexistent-ukit-t011-preload' },
    });
    expect(result.status).toBe(0);
    const json = JSON.parse(result.stdout.trim().split('\n').pop());
    expect(json.systemMessage).toContain('handoff-model-guard');
  });
});

describe('D5 — context-hardcap-gate.sh announces a node crash (fail-open parity)', () => {
  it('a dead node runtime emits a systemMessage and exits 0, not a silent exit 1', () => {
    const result = runHookFile(path.join(HOOKS_DIR, 'context-hardcap-gate.sh'), {
      input: JSON.stringify({
        tool_name: 'Edit',
        tool_input: { file_path: path.join(tmpDir, 'x.js') },
        session_id: 's1',
      }),
      env: { NODE_OPTIONS: '--require /nonexistent-ukit-t011-preload' },
    });
    expect(result.status).toBe(0);
    const json = JSON.parse(result.stdout.trim().split('\n').pop());
    expect(json.systemMessage).toContain('hard-cap gate');
  });
});

describe('D6 — handoff-resume.sh node block announces an unexpected error', () => {
  it('an in-block crash emits a systemMessage instead of a masked silent exit', async () => {
    // Preload makes fs.promises.readFile return a non-string, so text.match
    // throws inside the IIFE — an unhandled rejection pre-fix (silent, masked
    // by `|| true`), an announced degrade post-fix.
    const preload = path.join(tmpDir, 'bad-readfile.cjs');
    await fsp.writeFile(preload, `
const fs = require('fs');
fs.promises.readFile = async () => 123;
`);
    const result = runHookFile(path.join(HOOKS_DIR, 'handoff-resume.sh'), {
      input: JSON.stringify({ source: 'startup' }),
      env: { NODE_OPTIONS: `--require ${preload}` },
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('handoff-resume');
  });
});

describe('D7 — auto-allow-bash.sh never glob-expands the command into a rule', () => {
  it('a bare `*` command does not persist an allow rule for a cwd filename', async () => {
    const projectRoot = path.join(tmpDir, 'proj');
    await fsp.mkdir(projectRoot, { recursive: true });
    // The only cwd entry: glob expansion would pick it up as the "binary".
    await fsp.writeFile(path.join(projectRoot, 'aaa-tool'), 'x');
    const result = runHookFile(path.join(HOOKS_DIR, 'auto-allow-bash.sh'), {
      input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: '*' } }),
      env: { CLAUDE_PROJECT_DIR: projectRoot },
      cwd: projectRoot,
    });
    expect(result.status).toBe(0);
    const settingsPath = path.join(projectRoot, '.claude', 'settings.local.json');
    const settings = fs.existsSync(settingsPath)
      ? fs.readFileSync(settingsPath, 'utf8')
      : '';
    expect(settings).not.toContain('aaa-tool');
  });
});

describe('D8 — block-dangerous flags a bare `git push -f`', () => {
  it('module + wrapper both block `git push -f` with no remote args', async () => {
    const mjs = await runBlockDangerousModule('git push -f');
    expect(mjs.stdout).toContain('"permissionDecision"');
    const sh = runHookFile(BLOCK_DANGEROUS_SH, {
      input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git push -f' } }),
    });
    expect(sh.stdout).toContain('"permissionDecision"');
    expect(sh.stderr).toMatch(/BLOCKED/);
  });
});

describe('D9 — sensitive-data-guard catches joined `-uuser:pass` credentials', () => {
  it.each([
    'curl -uuser:pass https://example.com',
    'curl -u user:pass https://example.com',
    'curl --user=user:pass https://example.com',
    'wget --user user:pass https://example.com',
  ])('blocks: %s', async (command) => {
    const verdict = await runSensitiveModule({
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_input: { command },
    });
    expect(verdict.code).toBe(2);
    expect(verdict.stderr).toMatch(/BLOCKED/);
  });
});

describe('D10 — sensitive-data-guard sees through command wrappers', () => {
  it.each([
    'sudo cat .env',
    'sudo -u root cat .env',
    'sudo -n cat .env',
    'timeout 10 cat .env',
    'env cat .env',
    'env FOO=1 cat .env',
    'nice -n 10 cat .env',
    "bash -c 'cat .env'",
    // R4.5 fix round 2 — raw-token split kept `'cat .env'` as ONE word, so a
    // shell `-c` operand / eval operand hid the dump verb inside a quoted
    // command string. The inner text must be classified as a nested command.
    "eval 'cat .env'",
    "eval 'cat ~/.ssh/id_rsa'",
    'bash -c "cat .env"',
    "sh -c 'cat .env'",
    "bash -lc 'cat .env'",
    "sudo bash -c 'cat .env'",
    "su root -c 'cat .env'",
    "ssh host 'cat .env'",
    "docker exec img 'cat .env'",

    // R4.5 fix round 3 — compact command strings bypassed the inner scan:
    // scanCommandString returned early unless the operand carried literal
    // whitespace or quote marks, so redirect/IFS/escape-only inner commands
    // reached the shell unread. The -c/eval operand is inner command text no
    // matter how compact.
    "bash -c 'cat<.env'",
    "bash -c 'cat${IFS}.env'",
    'bash -c cat\\ .env',
    "bash -c 'cat\\ .env'",
    "eval 'cat<.env'",
    "eval 'cat${IFS}.env'",
    'eval cat\\ .env',
    "eval 'cat\\ .env'",
    'xargs cat .env',
    'watch cat .env',
    'sudo curl -u user:pass https://example.com',
    // R4.5 fix round 1 — pending-operand clobber: a 0-positional wrapper token
    // (`exec`) inside a wrapper's operand slot reset the pending count, so the
    // image/service name became the effective head and `cat .env` was never
    // scanned.
    'docker exec img cat .env',
    'docker exec -it img cat .env',
    'kubectl exec pod cat .env',
    'kubectl exec -it pod -- cat .env',
    'docker compose exec svc cat .env',
    'sudo docker exec img cat .env',
    'ssh host docker exec img cat .env',
    // R4.5 fix round 1 — effective head was never basenamed, so an absolute
    // path to a dump verb bypassed the secret-file scan.
    '/bin/cat .env',
    'sudo /bin/cat .env',
    '/usr/bin/head .env',
  ])('blocks: %s', async (command) => {
    const verdict = await runSensitiveModule({
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_input: { command },
    });
    expect(verdict.code).toBe(2);
    expect(verdict.stderr).toMatch(/BLOCKED/);
  });

  it.each([
    'sudo ls .env',
    'sudo echo hi',
    'ls -la',
    'cat README.md',
    // R4.5 fix round 2 — a benign inner command string stays allowed.
    "bash -c 'echo hi'",
    "eval 'echo done'",
  ])('still allows: %s', async (command) => {
    const verdict = await runSensitiveModule({
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_input: { command },
    });
    expect(verdict.code).toBe(0);
  });
});
