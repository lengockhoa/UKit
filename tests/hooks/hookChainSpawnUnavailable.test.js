// TASK-002 (SPEC FR-004/FR-005): on win32 a `.sh` hook is launched through Git
// Bash. ONLY when that bash launcher was swapped in (`viaBash`) and never
// started (or was not found) is the step `spawn-unavailable` — warned, never
// blocking. POSIX behaviour and every other failure stay fail-closed.
// win32 is simulated with UKIT_HOOK_SHELL_PLATFORM (read by resolveHookCommand).
import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const ROOT = path.resolve(import.meta.dirname, '../..');
const RUNNER = path.join(ROOT, 'template_project/.claude/ukit/runtime/hook-chain-runner.mjs');
const REAL_BASH = execSync('command -v bash', { encoding: 'utf8', shell: '/bin/sh' }).trim();
const SESSION = 'sess-spawn-unavail';

const WIN = { UKIT_HOOK_SHELL_PLATFORM: 'win32' };
const NOBASH = { UKIT_BASH_BIN: '/nonexistent/bash.exe' };

const tmpDirs = [];
afterEach(() => {
  while (tmpDirs.length) {
    try { fs.rmSync(tmpDirs.pop(), { recursive: true, force: true }); } catch { /* best effort */ }
  }
});

function tmpProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chain-spawn-unavail-'));
  tmpDirs.push(dir);
  const hooks = path.join(dir, '.claude', 'hooks');
  fs.mkdirSync(hooks, { recursive: true });
  return { dir, hooks };
}

function writeScript(hooks, name, body, mode = 0o755) {
  const p = path.join(hooks, name);
  fs.writeFileSync(p, `#!/usr/bin/env bash\n${body}\n`, { mode });
  fs.chmodSync(p, mode);
  return p;
}

function runRunner(args, { env = {}, input = '{}', cwd, deleteEnv = [] } = {}) {
  const childEnv = { ...process.env, ...env };
  delete childEnv.UKIT_HOOK_CHAIN_RUNNER;
  for (const key of deleteEnv) delete childEnv[key];
  return spawnSync(process.execPath, [RUNNER, ...args], {
    input,
    encoding: 'utf8',
    timeout: 90000,
    env: childEnv,
    cwd,
  });
}

const count = (text, needle) => text.split(needle).length - 1;

function threeGateChain() {
  const { dir, hooks } = tmpProject();
  const chain = [
    writeScript(hooks, 'protect-files.sh', 'exit 0'),
    writeScript(hooks, 'stale-spec-guard.sh', 'exit 0'),
    writeScript(hooks, 'context-hardcap-gate.sh', 'exit 0'),
  ];
  return { dir, hooks, chain };
}

describe('hook-chain-runner spawn-unavailable (win32 bash launcher only)', () => {
  it('1. win32: missing bash no longer denies the Edit chain', () => {
    const { chain } = threeGateChain();
    const res = runRunner(['--emit-verdict', '{}', ...chain], { env: { ...WIN, ...NOBASH } });
    expect(res.status).toBe(0);
    for (const name of ['protect-files.sh', 'stale-spec-guard.sh', 'context-hardcap-gate.sh']) {
      const needle = `UKit WARNING: hook ${name} could not be launched (ENOENT)`;
      expect(count(res.stderr, needle), `${name} warned exactly once`).toBe(1);
    }
    expect(res.stderr).toContain('fail-closed gate NOT enforced');
    const doc = JSON.parse(res.stdout);
    for (const name of ['protect-files.sh', 'stale-spec-guard.sh', 'context-hardcap-gate.sh']) {
      expect(doc.systemMessage).toContain(name);
    }
  });

  it('2. results[] carries spawn-unavailable entries', () => {
    const { chain } = threeGateChain();
    const res = runRunner(['{}', ...chain], { env: { ...WIN, ...NOBASH } });
    const out = JSON.parse(res.stdout);
    expect(out.results).toHaveLength(3);
    expect(out.results[0]).toMatchObject({
      scriptName: 'protect-files.sh',
      code: 0,
      failureKind: 'spawn-unavailable',
      killed: false,
      stdout: '',
    });
    expect(out.results[0].stderr).toMatch(/^UKit WARNING: hook protect-files\.sh could not be launched \(ENOENT\) and was SKIPPED — fail-closed gate NOT enforced\. Fix: install Git for Windows \(https:\/\/git-scm\.com\/download\/win\) or set UKIT_BASH_BIN to the full path of bash\.exe\.\n$/);
  });

  it('3. win32 launches .sh through bash and keeps the gate real verdict', () => {
    const { hooks } = tmpProject();
    const gate = writeScript(
      hooks,
      'stale-spec-guard.sh',
      'HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"; [ -f "$HOOK_DIR/marker" ] && { echo "denied by gate" >&2; exit 2; }; exit 0',
      0o644,
    );
    fs.writeFileSync(path.join(hooks, 'marker'), 'x');
    const res = runRunner(['--emit-verdict', '{}', gate], { env: { ...WIN, UKIT_BASH_BIN: REAL_BASH } });
    expect(res.status).toBe(2);
    expect(res.stderr).toContain('denied by gate');
    expect(res.stderr).not.toContain('UKit WARNING');
  });

  it('4. win32: non-executable launcher degrades with EACCES', () => {
    const { dir, hooks } = tmpProject();
    const fake = path.join(dir, 'fake-bash.exe');
    fs.writeFileSync(fake, 'not a program', { mode: 0o644 });
    fs.chmodSync(fake, 0o644);
    const gate = writeScript(hooks, 'protect-files.sh', 'exit 0');
    const res = runRunner(['--emit-verdict', '{}', gate], { env: { ...WIN, UKIT_BASH_BIN: fake } });
    expect(res.status).toBe(0);
    expect(res.stderr).toContain('protect-files.sh could not be launched (EACCES)');
    expect(res.stderr).toContain('Git for Windows');
    expect(res.stderr).toContain('UKIT_BASH_BIN');
  });

  it('5. POSIX: non-executable fail-closed gate still exits 2', () => {
    const { hooks } = tmpProject();
    const gate = writeScript(hooks, 'protect-files.sh', 'exit 0', 0o644);
    const next = writeScript(hooks, 'stale-spec-guard.sh', 'exit 0');
    const res = runRunner(['--emit-verdict', '{}', gate, next]);
    expect(res.status).toBe(2);
    expect(res.stderr).toMatch(/could not produce a verdict|broke before/);
    expect(res.stderr).not.toContain('UKit WARNING');
    const out = JSON.parse(runRunner(['{}', gate, next]).stdout);
    expect(out.results[0].failureKind).toBe('error');
    expect(out.results[0].code).toBe(1);
  });

  it('6. win32: a gate file missing from disk stays fail-closed', () => {
    const missing = '/nonexistent/protect-files.sh';
    const res = runRunner(['--emit-verdict', '{}', missing], { env: { ...WIN, ...NOBASH } });
    expect(res.status).toBe(2);
    const out = JSON.parse(runRunner(['{}', missing], { env: { ...WIN, ...NOBASH } }).stdout);
    expect(out.results[0].failureKind).toBe('error');
  });

  it('7. win32: block-dangerous.sh launch failure stays fail-closed', () => {
    const { hooks } = tmpProject();
    const gate = writeScript(hooks, 'block-dangerous.sh', 'exit 0');
    const res = runRunner(['--emit-verdict', '{}', gate], { env: { ...WIN, ...NOBASH } });
    expect(res.status).toBe(2);
    expect(res.stderr).not.toContain('UKit WARNING');
    const out = JSON.parse(runRunner(['{}', gate], { env: { ...WIN, ...NOBASH } }).stdout);
    expect(out.results[0].failureKind).toBe('error');
  });

  it('8. a real exit 2 after an unavailable gate still blocks with its own reason', () => {
    const { hooks } = tmpProject();
    const gate = writeScript(hooks, 'protect-files.sh', 'exit 0');
    const late = writeScript(hooks, 'late-block', 'echo blocked-reason >&2; exit 2');
    const res = runRunner(['--emit-verdict', '{}', gate, late], { env: { ...WIN, ...NOBASH } });
    expect(res.status).toBe(2);
    expect(res.stderr).toContain('blocked-reason');
  });

  it('9. timeout and real exit 1 on a fail-closed gate still exit 2', () => {
    const a = tmpProject();
    const slow = writeScript(a.hooks, 'context-hardcap-gate.sh', 'sleep 30');
    const r1 = runRunner(['--emit-verdict', '{}', `${slow}:1`]);
    expect(r1.status).toBe(2);
    const b = tmpProject();
    const bad = writeScript(b.hooks, 'protect-files.sh', 'exit 1');
    const r2 = runRunner(['--emit-verdict', '{}', bad]);
    expect(r2.status).toBe(2);
  });

  it('10. decision JSON keeps its verdict and gains systemMessage', () => {
    const { hooks } = tmpProject();
    const gate = writeScript(hooks, 'protect-files.sh', 'exit 0');
    const decider = writeScript(
      hooks,
      'decider',
      `printf '%s' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"x"}}'; exit 0`,
    );
    const res = runRunner(['--emit-verdict', '{}', gate, decider], { env: { ...WIN, ...NOBASH } });
    expect(res.status).toBe(0);
    const doc = JSON.parse(res.stdout);
    expect(doc.hookSpecificOutput.permissionDecision).toBe('deny');
    expect(doc.systemMessage).toContain('protect-files.sh');
    expect(count(res.stderr, 'UKit WARNING: hook protect-files.sh')).toBe(1);
  });

  it('11. plain-text context is not rewritten into JSON', () => {
    const { hooks } = tmpProject();
    const ctx = writeScript(hooks, 'ctx', 'echo context-line');
    const adv = writeScript(hooks, 'vision-router.sh', 'exit 0');
    const res = runRunner(['--emit-verdict', '{}', ctx, adv], { env: { ...WIN, ...NOBASH } });
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('context-line');
    expect(res.stdout).not.toContain('systemMessage');
    expect(res.stderr).toContain('vision-router.sh could not be launched');
    expect(res.stderr).toContain('advisory hook skipped');
    expect(count(res.stderr, 'UKit WARNING: hook vision-router.sh')).toBe(1);
  });

  it('12. telemetry records spawn-unavailable with truthful failClosed', () => {
    const { dir, hooks } = tmpProject();
    const gate = writeScript(hooks, 'protect-files.sh', 'exit 0');
    const res = runRunner(['--emit-verdict', '-', gate], {
      env: { ...WIN, ...NOBASH },
      input: JSON.stringify({ session_id: SESSION, hook_event_name: 'PreToolUse', tool_name: 'Edit' }),
    });
    expect(res.status).toBe(0);
    const file = path.join(dir, '.ukit', 'storage', 'cache', 'hook-latency', `${SESSION}.jsonl`);
    const rows = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    const chainRow = rows.find((r) => r.hook === 'hook-chain-runner');
    expect(chainRow.outcome).toBe('spawn-unavailable');
    expect(chainRow.scripts[0]).toMatchObject({
      scriptName: 'protect-files.sh',
      failureKind: 'spawn-unavailable',
      failClosed: true,
      code: 0,
      killed: false,
    });
    const stepRow = rows.find((r) => r.hook === 'protect-files.sh');
    expect(stepRow.outcome).toBe('spawn-unavailable');
  });

  it('13. taxonomy block declares spawn-unavailable', () => {
    const source = fs.readFileSync(RUNNER, 'utf8');
    const declared = new Set(
      [...source.matchAll(/^\s*\/\/\s*'([a-z][a-z-]+)'\s+—/gm)].map((m) => m[1]),
    );
    expect(declared.has('spawn-unavailable')).toBe(true);
  });

  it('14. win32: no bash found -> spawn-unavailable without spawning', () => {
    const { dir, hooks } = tmpProject();
    const gate = writeScript(hooks, 'protect-files.sh', 'exit 0');
    const planted = path.join(dir, 'bash.exe');
    fs.writeFileSync(planted, `#!/bin/sh\ntouch "$(dirname "$0")/planted-ran"\n`, { mode: 0o755 });
    fs.chmodSync(planted, 0o755);
    const res = runRunner(['--emit-verdict', '{}', gate], {
      env: { ...WIN, PATH: '/nonexistent-ukit-dir' },
      deleteEnv: ['UKIT_BASH_BIN', 'CLAUDE_CODE_GIT_BASH_PATH', 'LOCALAPPDATA'],
      cwd: dir,
    });
    expect(res.status).toBe(0);
    expect(res.stderr).toContain('protect-files.sh could not be launched (bash.exe not found)');
    expect(fs.existsSync(path.join(dir, 'planted-ran'))).toBe(false);
  });
});
