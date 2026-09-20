import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const PROJECT_ROOT = path.resolve(process.cwd());
const HOOK = path.join(PROJECT_ROOT, 'templates', '.claude', 'hooks', 'block-dangerous.sh');

// TASK-223: decisions now exit 0 on the direct host, so stderr must be captured
// on the success path too — execFileSync only exposes stderr on a thrown error.
function runHook(command, { env = process.env } = {}) {
  const input = JSON.stringify({ tool_input: { command } });
  const result = spawnSync('bash', [HOOK], { input, encoding: 'utf8', env });
  return {
    status: Number(result.status ?? 1),
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

describe('block-dangerous.sh', () => {
  it('allows a grep search whose pattern merely mentions a dangerous string', () => {
    const result = runHook('grep -rn "rm -rf" .');
    expect(result.status).toBe(0);
  });

  it('allows an echo that merely prints a dangerous string as text', () => {
    const result = runHook('echo "rm -rf /tmp/foo"');
    expect(result.status).toBe(0);
  });

  it('still blocks echo piping the dangerous text into a real shell', () => {
    const result = runHook('echo "rm -rf /" | bash');
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/BLOCKED/);
  });

  it('returns a structured human-decision result for a real rm -rf / without echoing the command', () => {
    const result = runHook('rm -rf /');
    expect(result.status).toBe(0);
    const decision = JSON.parse(result.stdout);
    expect(decision).toMatchObject({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
      },
    });
    expect(decision.hookSpecificOutput.permissionDecisionReason).toMatch(/dangerous|irreversible|destructive/i);
    expect(decision.hookSpecificOutput.permissionDecisionReason).not.toContain('rm -rf /');
    expect(result.stderr).not.toContain('rm -rf /');
  });

  it('does not echo secret values in a dangerous-command decision', () => {
    const secret = 'ukit-secret-value-9f3a';
    const result = runHook(`git push --force origin main # ${secret}`);
    expect(result.status).toBe(0);
    const output = `${result.stdout}\n${result.stderr}`;
    expect(output).not.toContain(secret);
    expect(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision).toBe('deny');
  });

  it('still blocks a real rm -rf ~', () => {
    const result = runHook('rm -rf ~');
    expect(result.status).toBe(0);
  });

  it('still blocks a real rm -rf of the current directory', () => {
    const result = runHook('rm -rf .');
    expect(result.status).toBe(0);
  });

  it('still blocks rm -rf of an unsafe relative parent path', () => {
    const result = runHook('rm -rf ../important');
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/Unsafe delete target/);
  });

  it('still blocks git push --force', () => {
    const result = runHook('git push --force origin main');
    expect(result.status).toBe(0);
  });

  it('still blocks git reset --hard', () => {
    const result = runHook('git reset --hard HEAD~1');
    expect(result.status).toBe(0);
  });

  it('allows rm -rf of an allowlisted safe cleanup directory (node_modules)', () => {
    const result = runHook('rm -rf node_modules');
    expect(result.status).toBe(0);
  });

  it('allows rm -rf of an allowlisted safe cleanup directory with a ./ prefix (./dist)', () => {
    const result = runHook('rm -rf ./dist');
    expect(result.status).toBe(0);
  });

  // 2026-09-10 audit regressions: the old single-token flag regex only recognized
  // joined flags (-rf/-fr) or two enumerated long-form pairs, and the allowlist was
  // tested against the WHOLE command, so one safe word legitimised every sibling target.
  it('blocks split short flags: rm -r -f /x', () => {
    const result = runHook('rm -r -f /x');
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/Unsafe delete target/);
  });

  it('blocks mixed long/short split flags: rm --force -r /x', () => {
    const result = runHook('rm --force -r /x');
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/Unsafe delete target/);
  });

  it('blocks split long flags: rm --recursive --force /x', () => {
    const result = runHook('rm --recursive --force /x');
    expect(result.status).toBe(0);
  });

  it('blocks an unsafe sibling next to an allowlisted target: rm -rf dist /', () => {
    const result = runHook('rm -rf dist /');
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/Unsafe delete target/);
  });

  it('blocks a non-allowlisted sibling next to a safe target: rm -rf build/ src/', () => {
    const result = runHook('rm -rf build/ src/');
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/outside safe cleanup targets/);
  });

  it('blocks a wrapped rm against an absolute path inside quotes', () => {
    const result = runHook('bash -c "rm -r -f /etc/x"');
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/Unsafe delete target/);
  });

  it('blocks when only the second segment of a compound command is unsafe', () => {
    const result = runHook('rm -rf dist && rm -r -f /');
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/Unsafe delete target/);
  });

  it('still allows a compound command whose rm segments are all allowlisted', () => {
    const result = runHook('rm -rf node_modules && rm -r -f ./dist');
    expect(result.status).toBe(0);
  });

  it('still blocks dangerous commands when jq is unavailable (stock macOS)', () => {
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-no-jq-'));
    try {
      const fakeJq = path.join(bin, 'jq');
      fs.writeFileSync(fakeJq, '#!/bin/sh\nexit 127\n');
      fs.chmodSync(fakeJq, 0o755);
      const result = runHook('rm -r -f /x', { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
      expect(result.status).toBe(0);
      expect(result.stderr).toMatch(/Unsafe delete target/);
    } finally {
      fs.rmSync(bin, { recursive: true, force: true });
    }
  });
});
